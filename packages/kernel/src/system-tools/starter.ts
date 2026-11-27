import { speakerOf } from "@os-playground/session";

import type { KernelConfig } from "../config";
import { liveIn } from "../registry";
import type { ToolCaller } from "./registry";

/**
 * 도구를 부른 턴을 시작한 사람(사람이 보낸 마지막 메시지의 말한 이). 사람이 시작하지 않은 턴(일정 · 웹훅 · 작업 감시자)이면 `undefined` 다.
 *
 * ⚠ 실행되는 턴의 이벤트는 아직 DB 에 다 오르지 않았을 수 있어 메모리의 세션을 먼저 본다.
 */
const lastSaid = async (caller: ToolCaller, config: KernelConfig) =>
{
    const live = await liveIn(config, caller.sessionId);
    const events = live === undefined ? (await config.store.readEvents(caller.sessionId)).map((entry) => entry.event) : live.events.map((timed) => timed.event);
    const said = [...events].reverse().find((event) => event.kind === "user.said");

    return said?.kind === "user.said" ? said : undefined;
};

export const turnStarterOf = async (caller: ToolCaller, config: KernelConfig): Promise<string | undefined> =>
{
    const said = await lastSaid(caller, config);

    return said === undefined ? undefined : speakerOf(said)?.userId;
};

/**
 * 도구를 부른 턴의 말을 사람이 직접 했는가. 사람이 보낸 말(`by`)이나 채널에 남긴 말(`inbound.person`)이면 그 사람이고,
 * 코디네이터가 사람 대신 맡긴 말(`relay.onBehalfOf`)은 사람이 그 자리에서 한 말이 아니라 `undefined` 다. 워크플로의 승인이 쓴다
 */
export const directSpeakerOf = async (caller: ToolCaller, config: KernelConfig): Promise<string | undefined> =>
{
    const said = await lastSaid(caller, config);

    return (said?.by ?? said?.inbound?.person)?.userId;
};

/** 도구를 부른 턴이 워크플로가 맡긴 말(`ctx.agent`)로 시작했는가. 그 턴에서는 워크플로를 쓰지 못한다(`workflow-gate.ts`) */
export const workflowTurn = async (caller: ToolCaller, config: KernelConfig): Promise<boolean> =>
    (await lastSaid(caller, config))?.workflow !== undefined;
