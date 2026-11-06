import { nextWakeAt, type SessionWake } from "@os-playground/agents";

import { kernelEnv, systemKernel, type KernelConfig, type KernelEnv } from "./config";
import { whenIdle } from "./idle";
import { sendMessage } from "./turns";
import { SAFETY_NET_MS, wakeClock, type WakeClock } from "./wake-clock";

/**
 * 때가 온 세션의 예약(`session_wake`, 2026-11-06)마다 그 세션에 예약한 말을 보낸다. 예약은 에이전트가 시스템 도구(`system-tools/wake.ts`)로 적고,
 * 깨우는 쪽은 둘이다(`wake-clock.ts`).
 *
 * - 시계 한 번(`wakeSessions`): 때가 온 예약을 장부에서 훑는다. 바깥 시계(Vercel Schedules)를 쓰면 그 시계가 놓친 것만(`SAFETY_NET_MS` 이 지난 것) 훑는다.
 * - 바깥 시계(`fireScheduledWake`): Vercel 이 큐로 알린 예약 하나만 처리한다.
 *
 * ⚠ **먼저 넘기고 그다음 보낸다.** 장부가 기다리는 행 가운데 그 때인 것만 넘기므로(`advanceSessionWake`), 깨우는 쪽 둘이 함께 와도 · 큐가 같은 실행을
 *    두 번 보내도 한 번만 보낸다. 보내다 실패해도 그 때는 다시 보내지 않는다.
 * ⚠ 되풀이는 깨운 때 다음의 실행으로 옮기고, 7일이 지나면 끝낸다. 밀린 것은 한 번만 보내고 다음 때로 간다.
 * ⚠ 멈춘 배포 · 없는 배포의 예약은 보내지 않고 끝낸다(`expired`). 다시 켜도 되살리지 않는다. 그 세션이 도는 중이면 대기열에 선다.
 * ⚠ 끝난 예약은 바깥 시계에서도 거둔다. 되풀이의 cron 이 7일 뒤에도 Vercel 에서 돌지 않게 한다.
 */
const fire = async (wake: SessionWake, config: KernelConfig, now: Date, clock: WakeClock): Promise<SessionWake | undefined> =>
{
    const deployment = await config.store.getInstance(config.tenantId, wake.instanceId);
    const live = deployment !== undefined && deployment.status === "active";
    // ⚠ 때보다 일찍 불려도(시계 차이) 다음 때는 이 예약의 때 뒤로 잡는다. 그러지 않으면 같은 때로 옮겨 두 번 깨운다
    const next = live ? nextWakeAt(wake, new Date(Math.max(now.getTime(), Date.parse(wake.at)))) : undefined;
    const claimed = await config.store.advanceSessionWake(config.tenantId, wake.id, {
        from: wake.at,
        ...(next === undefined ? {} : { next }),
        status: live ? "fired" : "expired",
        now: now.toISOString(),
    });

    if (claimed === undefined)
    {
        return undefined;
    }

    if (claimed.status !== "pending")
    {
        await clock.disarm(claimed).catch((error: unknown) => console.error(`[kernel] 끝난 예약을 바깥 시계에서 거두지 못했어요(${wake.id})`, error instanceof Error ? error.message : error));
    }

    if (!live)
    {
        return undefined;
    }

    const result = await sendMessage(wake.sessionId, { text: wake.prompt }, config).catch((error: unknown) =>
    {
        console.error(`[kernel] 예약한 말을 세션에 보내지 못했어요(${wake.id})`, error instanceof Error ? error.message : error);

        return "missing" as const;
    });

    return result === "missing" ? undefined : claimed;
};

/** 시계 한 번. 때가 온 예약(바깥 시계를 쓰면 그 시계가 놓친 예약)을 처리하고, 말을 보낸 예약을 돌려준다 */
export const wakeSessions = async (config: KernelConfig, now: Date = new Date(), clock: WakeClock = wakeClock()): Promise<ReadonlyArray<SessionWake>> =>
{
    const sent: Array<SessionWake> = [];
    const until = clock.kind === "tick" ? now : new Date(now.getTime() - SAFETY_NET_MS);

    for (const wake of await config.store.dueSessionWakes(config.tenantId, until.toISOString()))
    {
        const done = await fire(wake, config, now, clock);

        if (done !== undefined)
        {
            sent.push(done);
        }
    }

    return sent;
};

/** 바깥 시계가 깨운 예약 하나를 처리한다. 고칠 일이 없으면(없는 예약 · 끝난 예약 · 아직 때가 아닌 예약) `undefined` 다 */
export const fireScheduledWake = async (
    payload: { readonly tenantId: string; readonly wakeId: string },
    env: KernelEnv = kernelEnv(),
    now: Date = new Date(),
    clock: WakeClock = wakeClock(),
): Promise<SessionWake | undefined> =>
{
    if (!(await env.store.listTenants()).some((tenant) => tenant.id === payload.tenantId))
    {
        return undefined;
    }

    const config = systemKernel(payload.tenantId, "schedule", env);
    const wake = (await config.store.listSessionWakes(config.tenantId, { status: "pending" })).find((each) => each.id === payload.wakeId);

    // ⚠ 큐가 보낸 값만 믿지 않는다. 장부의 그 예약이 기다리는 중이고 때가 왔을 때만(지터를 생각해 1분 이르게까지) 처리한다
    if (wake === undefined)
    {
        // 장부에 없거나 끝난 예약이 아직 불리면 바깥 시계에 남은 찌꺼기다. 거두고 끝낸다
        await clock.disarm({ id: payload.wakeId, tenantId: payload.tenantId }).catch((error: unknown) => console.error(`[kernel] 남은 예약을 바깥 시계에서 거두지 못했어요(${payload.wakeId})`, error instanceof Error ? error.message : error));

        return undefined;
    }

    if (Date.parse(wake.at) > now.getTime() + 60_000)
    {
        return undefined;
    }

    const fired = await fire(wake, config, now, clock);

    // ⚠ 차례는 띄워 두고 돌아오므로, 큐 소비 함수는 끝날 때까지 기다려야 함수가 차례 도중에 멈추지 않는다
    if (fired !== undefined)
    {
        await whenIdle(fired.sessionId);
    }

    return fired;
};
