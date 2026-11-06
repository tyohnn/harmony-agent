import { nextWakeAt, type SessionWake } from "@os-playground/agents";

import type { KernelConfig } from "./config";
import { sendMessage } from "./turns";

/**
 * 때가 온 세션의 예약(`session_wake`, 2026-11-06)마다 그 세션에 예약한 말을 보낸다. 시계(`scheduler.ts`)가 조직마다 시스템으로 부른다.
 * 예약은 에이전트가 시스템 도구(`system-tools/wake.ts`)로 적는다.
 *
 * ⚠ **먼저 넘기고 그다음 보낸다.** 장부가 기다리는 행 가운데 그 때인 것만 넘기므로(`advanceSessionWake`), 시계 둘이 함께 불러도 한 번만 보낸다.
 *    보내다 실패해도 그 때는 다시 보내지 않는다.
 * ⚠ 되풀이는 깨운 때 다음의 실행으로 옮기고, 7일이 지나면 끝낸다. 서버가 꺼져 있다 켜지면 밀린 것은 한 번만 보내고 다음 때로 간다.
 * ⚠ 멈춘 배포 · 없는 배포의 예약은 보내지 않고 끝낸다(`expired`). 다시 켜도 되살리지 않는다. 그 세션이 도는 중이면 대기열에 선다.
 */
export const wakeSessions = async (config: KernelConfig, now: Date = new Date()): Promise<ReadonlyArray<SessionWake>> =>
{
    const sent: Array<SessionWake> = [];

    for (const wake of await config.store.dueSessionWakes(config.tenantId, now.toISOString()))
    {
        const deployment = await config.store.getInstance(config.tenantId, wake.instanceId);
        const live = deployment !== undefined && deployment.status === "active";
        const next = live ? nextWakeAt(wake, now) : undefined;
        const claimed = await config.store.advanceSessionWake(config.tenantId, wake.id, {
            from: wake.at,
            ...(next === undefined ? {} : { next }),
            status: live ? "fired" : "expired",
            now: now.toISOString(),
        });

        if (claimed === undefined || !live)
        {
            continue;
        }

        const result = await sendMessage(wake.sessionId, { text: wake.prompt }, config).catch((error: unknown) =>
        {
            console.error(`[kernel] 예약한 말을 세션에 보내지 못했어요(${wake.id})`, error instanceof Error ? error.message : error);

            return "missing" as const;
        });

        if (result !== "missing")
        {
            sent.push(claimed);
        }
    }

    return sent;
};
