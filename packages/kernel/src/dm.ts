import type { SessionRecord } from "@os-playground/agents";

import { personOf, type KernelConfig } from "./config";
import { sendMessage, startInstanceSession, type OutgoingMessage, type StartedSession } from "./turns";

/**
 * 배포와 사람 사이의 DM(2026-11-08, `docs/decisions/2026-11-08-배포-없이-연-세션을-걷고-기본-에이전트-하모니와의-DM-으로-두며-DM-은-채널-모양이다.md`).
 *
 * ⚠ **DM 은 (배포, 사람)마다 대화 하나다.** 사이드바의 DM 한 줄이 곧 이 세션이고, 같은 배포에게 다시 말하면 이 세션을 잇는다. 세션의 헤더에
 *    `dm: true` 를 적어 찾는다. 보관한 DM 은 잇지 않고 다음 메시지에서 새 DM 을 연다.
 * ⚠ **찾을 때는 호출한 사람이 연 DM 만 본다.** 남의 DM 은 같은 배포여도 찾지 않으므로 이을 경로가 없다. 보는 판정(`canSeeSession`)은 이 세션이 연 사람의
 *    것이라는 자리(`SessionSeat.openedBy`)로 따로 지킨다.
 * ⚠ 자리는 지금의 DM 자리 그대로다(`<배포>/dm:<사람>`, `runner/host.ts` 의 `seatKey`). 디스크 · DM 공간 · 메모리가 사람마다 따로다.
 */
export const dmSessionOf = async (instanceId: string, config: KernelConfig): Promise<SessionRecord | undefined> =>
{
    const person = personOf(config);

    if (person === undefined)
    {
        return undefined;
    }

    const sessions = await config.store.listSessions(config.tenantId, { instanceId, archived: false });

    // ⚠ DB 는 새것이 앞인 차례로 돌려준다. 겹쳐 열린 DM 이 있으면 가장 최근 것을 잇는다
    return sessions.find((session) => session.header.dm === true && session.openedBy === person.userId);
};

/** DM 에 말한다. 그 사람의 DM 이 있으면 잇고, 없으면 연다. 없는 배포 · 사람이 아닌 호출하는 쪽이면 `missing` 이다 */
export const sendToDm = async (instanceId: string, message: OutgoingMessage, config: KernelConfig): Promise<StartedSession | "missing"> =>
{
    if (personOf(config) === undefined)
    {
        return "missing";
    }

    const existing = await dmSessionOf(instanceId, config);

    if (existing !== undefined && (await sendMessage(existing.id, message, config)) !== "missing")
    {
        return { id: existing.id, mode: config.mode };
    }

    return (await startInstanceSession(instanceId, message, config, { dm: true })) ?? "missing";
};
