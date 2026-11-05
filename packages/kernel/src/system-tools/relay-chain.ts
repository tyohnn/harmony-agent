import { chainOf, nextRelay, RELAY_LIMIT, turnRef, type RelayChain, type RelayVerdict } from "@os-playground/agents";
import type { Relay, SessionEvent, TurnOptions } from "@os-playground/session";

import { channelOfSession } from "../channel-origin";
import type { KernelConfig } from "../config";
import { postToInbox } from "../inbox";
import { liveIn } from "../registry";
import type { ToolCaller } from "./registry";

/**
 * 말을 전하는 시스템 도구(`thread.open` · `thread.send` · `coordinator.send`)가 함께 쓰는 사슬(10c-4). 사람이 끼지 않은 채 에이전트끼리
 * 전하는 차례는 사람의 말 하나 뒤에 세 번까지다(도메인의 `nextRelay`).
 *
 * ⚠ **지금 차례가 선 사슬은 그 차례를 연 말에서 읽는다.** 연 말에 꼬리표가 있으면 그 사슬을 잇고, 없으면(사람의 말 · 시계 · 웹훅) 그
 *    차례에서 새로 선다. 도는 차례는 메모리의 세션에, 아니면 장부에 있다.
 * ⚠ **넘으면 보내지 않고 받은편지함에 한 번 알린다.** 모델이 거절을 읽고 다시 불러도 같은 사슬이면 다시 올리지 않는다. 알림을 한 번만
 *    올리는 기억은 이 프로세스 안에 있다. 서버가 다시 뜨면 같은 사슬이 한 번 더 알릴 수 있다.
 * ⚠ 전한 말은 보낸 차례의 고른 것(모델 · 노력 · 권한 방식)을 그대로 싣는다. 사람이 고른 값이 사슬을 따라 간다.
 */
export interface TurnChain
{
    readonly chain: RelayChain;
    readonly options?: TurnOptions;
}

/** 그 조직의 그 세션의 사건. 도는 세션은 메모리에서, 아니면 장부에서 읽는다. 다른 조직의 세션이면 빈 목록이다 */
const eventsOf = async (sessionId: string, config: KernelConfig): Promise<ReadonlyArray<SessionEvent>> =>
{
    const running = liveIn(config, sessionId);

    if (running !== undefined)
    {
        return running.events.map((timed) => timed.event);
    }

    return (await config.store.getSession(config.tenantId, sessionId)) === undefined ? [] : (await config.store.readEvents(sessionId)).map((entry) => entry.event);
};

/** 그 세션의 지금 차례가 선 사슬과 그 차례의 고른 것 */
export const turnChain = async (sessionId: string, config: KernelConfig): Promise<TurnChain> =>
{
    const said = (await eventsOf(sessionId, config)).flatMap((event) => (event.kind === "user.said" ? [event] : []));
    const opening = said.at(-1);

    return { chain: chainOf(opening, turnRef(sessionId, Math.max(said.length - 1, 0))), ...(opening?.options === undefined ? {} : { options: opening.options }) };
};

/** 전한 말의 꼬리표 */
export const relayMark = (via: Relay["via"], from: { readonly instanceId: string; readonly name: string }, caller: ToolCaller, chain: RelayChain, threadId?: string): Relay => ({
    via,
    from,
    sessionId: caller.sessionId,
    ...(threadId === undefined ? {} : { threadId }),
    origin: chain.origin,
    hops: chain.hops,
});

const holder = globalThis as typeof globalThis & { osPlaygroundStoppedChains?: Set<string> };

const STOPPED_LIMIT = 1_000;

const EXCERPT = 200;

/** 사슬이 상한을 넘었을 때 모델에게 돌려줄 글. 모델이 거의 그대로 사람에게 옮기므로 해요체다 */
export const tooManyMessage = (verdict: Extract<RelayVerdict, { kind: "too_many" }>): string =>
    `사람의 말 하나 뒤에 에이전트끼리는 ${verdict.limit}번까지 말을 전해요. 이번이 ${verdict.hops + 1}번째라 보내지 않았고 받은편지함에 알렸어요. 지금까지의 결과는 이 세션의 답으로 남겨 주세요.`;

/**
 * 사슬이 상한을 넘어 멈췄음을 받은편지함에 알린다. 보낸 이는 부른 세션과 그 배포이고, 그 세션이 선 채널 · 스레드를 싣는다. 같은 사슬은
 * 한 번만 올린다.
 */
export const reportStopped = async (caller: ToolCaller, verdict: Extract<RelayVerdict, { kind: "too_many" }>, route: { readonly from: string; readonly to: string; readonly text: string }, config: KernelConfig): Promise<void> =>
{
    holder.osPlaygroundStoppedChains ??= new Set();

    const stopped = holder.osPlaygroundStoppedChains;
    const key = `${config.tenantId}/${verdict.origin}`;

    if (stopped.has(key))
    {
        return;
    }

    if (stopped.size >= STOPPED_LIMIT)
    {
        stopped.clear();
    }

    stopped.add(key);

    const origin = await channelOfSession(caller.sessionId, config);
    const excerpt = route.text.length > EXCERPT ? `${route.text.slice(0, EXCERPT)}…` : route.text;
    const posted = await postToInbox(
        {
            title: "에이전트끼리 말 전하기를 멈췄어요",
            body: `사람의 말 하나 뒤에 에이전트끼리는 ${RELAY_LIMIT}번까지 말을 전해요. 이어 가려면 그 스레드에서 직접 답해 주세요.\n\n${route.from} → ${route.to}: ${excerpt}`,
        },
        {
            type: "session_actor",
            sessionId: caller.sessionId,
            instanceId: caller.instanceId,
            ...(origin === undefined ? {} : { channel: origin.info.scope, ...(origin.threadId === undefined ? {} : { threadId: origin.threadId }) }),
        },
        config,
    );

    if (!posted.ok)
    {
        console.warn(`[kernel] 말 전하기를 멈췄다는 알림을 올리지 못했어요(${caller.sessionId}): ${posted.reason}`);
    }
};

/** 한 번 더 전해도 되는지 잰다. 넘으면 받은편지함에 알리고 모델에게 줄 글을 돌려준다 */
export const relayOrStop = async (caller: ToolCaller, route: { readonly from: string; readonly to: string; readonly text: string }, config: KernelConfig): Promise<{ readonly ok: true; readonly chain: RelayChain; readonly options?: TurnOptions } | { readonly ok: false; readonly message: string }> =>
{
    const turn = await turnChain(caller.sessionId, config);
    const verdict = nextRelay(turn.chain);

    if (verdict.kind === "too_many")
    {
        await reportStopped(caller, verdict, route, config);

        return { ok: false, message: tooManyMessage(verdict) };
    }

    return { ok: true, chain: verdict.chain, ...(turn.options === undefined ? {} : { options: turn.options }) };
};
