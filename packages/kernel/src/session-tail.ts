import type { TimedEvent } from "@os-playground/session";

import { seesSeat } from "./access";
import type { KernelConfig } from "./config";
import type { LiveSession } from "./registry";

// 다른 인스턴스가 DB 에 덧붙인 이벤트를 메모리의 세션에 이어 붙인다(2026-11-07). `registry.ts` 의 세션 찾기와 구독이 쓴다.

/** 세션마다 이어 읽는 중인 읽기. 둘이 함께 읽어 같은 이벤트를 두 번 넣지 않게 한다 */
const catchingUp = new WeakMap<LiveSession, Promise<void>>();

/** 세션마다 마지막으로 DB 를 읽은 시각. 구독이 여럿이어도 DB 는 `TAIL_MS` 에 한 번쯤만 읽는다 */
const lastRead = new WeakMap<LiveSession, number>();

/** DB 에 쓰지 못한 이벤트가 있어 메모리와 DB 의 이벤트 수가 어긋난 세션 */
const drifted = new WeakSet<LiveSession>();

/** 구독이 보는 판정을 다시 비교하는 사이(이어 읽기 몇 번마다). 비공개 채널에서 빠진 사람에게 이벤트를 계속 흘리지 않게 한다 */
const RECHECK_TICKS = 30;

/** 다른 인스턴스가 DB 에 덧붙인 이벤트를 이어 읽는 사이. 셸의 흐름(SSE)이 이만큼 늦게 받는다 */
export const TAIL_MS = 1000;

/**
 * 다른 인스턴스가 DB 에 덧붙인 이벤트를 메모리의 세션에 이어 붙이고 구독자에게 넘긴다(2026-11-07). 턴을 실행한 인스턴스와 셸의 흐름을 받는
 * 인스턴스가 다를 수 있어서다(Workflow SDK 의 단계).
 *
 * ⚠ 이 인스턴스가 턴을 실행하는 동안(턴 · 대기열)은 읽지 않는다. 이벤트는 이 인스턴스가 내고 있고, DB 에는 아직 덧붙는 중이다.
 * ⚠ 이어 붙인 이벤트는 DB 에서 온 것이라 다시 덧붙이지 않는다. 읽는 사이에 이벤트가 늘었으면 이번 것은 버리고 다음에 다시 읽는다.
 * ⚠ 메모리의 이벤트 수를 DB 의 차례로 쓴다. 둘이 하나씩 맞는다고 보는 것이라, DB 에 쓰지 못한 이벤트가 있으면(`drifted`) DB 의 이벤트로 통째로 다시 맞춘다.
 *    이미 넘긴 이벤트는 다시 넘기지 않는다.
 * ⚠ 두 인스턴스가 한 세션의 턴을 함께 실행하는 일은 막지 않는다. 턴을 한 곳에서만 실행하는 것은 Workflow 의 단계(PR 2)가 맡는다.
 */
export const catchUp = (session: LiveSession, config: KernelConfig): Promise<void> =>
{
    const running = catchingUp.get(session);

    if (running !== undefined)
    {
        return running;
    }

    const reading = (async (): Promise<void> =>
    {
        if (session.turn !== undefined || session.queue.length > 0)
        {
            return;
        }

        await session.persisted;
        lastRead.set(session, Date.now());

        if (drifted.has(session))
        {
            const all = await config.store.readEvents(session.id);

            if (session.turn === undefined && session.queue.length === 0)
            {
                drifted.delete(session);
                session.events.splice(0, session.events.length, ...all.map((entry) => ({ at: entry.at, event: entry.event })));
            }

            return;
        }

        const from = session.events.length;
        const fresh = await config.store.readEvents(session.id, from);

        if (session.turn !== undefined || session.events.length !== from)
        {
            return;
        }

        for (const entry of fresh)
        {
            const timed: TimedEvent = { at: entry.at, event: entry.event };

            session.events.push(timed);
            session.listeners.forEach((listener) => listener(timed, session.events.length - 1));
        }
    })().finally(() => catchingUp.delete(session));

    catchingUp.set(session, reading);

    return reading;
};

/** DB 에 쓰지 못한 이벤트가 있는 세션으로 적는다. 다음 이어 읽기가 DB 의 이벤트로 다시 맞춘다 */
export const markDrifted = (session: LiveSession): void =>
{
    drifted.add(session);
};

/**
 * 구독 하나의 이어 읽기. `TAIL_MS` 마다 DB 를 이어 읽고, 같은 세션의 다른 구독이 방금 읽었으면 건너뛴다. `RECHECK_TICKS` 마다 보는 판정을
 * 다시 비교하고, 볼 수 없게 되었으면 `lost` 를 호출하고 멈춘다. 돌려준 함수로 멈춘다.
 */
export const tailSession = (session: LiveSession, config: KernelConfig, lost: () => void): (() => void) =>
{
    let ticks = 0;
    const stop = (): void =>
    {
        clearInterval(tail);
        lost();
    };
    const tick = async (): Promise<void> =>
    {
        ticks += 1;

        if (ticks % RECHECK_TICKS === 0 && !await seesSeat(session.seat, config))
        {
            stop();

            return;
        }

        if (Date.now() - (lastRead.get(session) ?? 0) >= TAIL_MS / 2)
        {
            await catchUp(session, config);
        }
    };
    const tail = setInterval(() =>
    {
        tick().catch((error: unknown) => console.error(`[kernel] DB 의 이벤트를 이어 읽지 못했어요(${session.id})`, error));
    }, TAIL_MS);

    // ⚠ 이어 읽기 때문에 프로세스가 끝나지 못하는 일은 없게 한다
    tail.unref();

    return stop;
};
