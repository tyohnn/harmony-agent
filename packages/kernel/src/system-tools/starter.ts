import { speakerOf } from "@os-playground/session";

import type { KernelConfig } from "../config";
import { liveIn } from "../registry";
import type { ToolCaller } from "./registry";

/**
 * 도구를 부른 턴을 시작한 사람(사람이 보낸 마지막 메시지의 말한 이). 사람이 시작하지 않은 턴(일정 · 웹훅 · 작업 감시자)이면 `undefined` 다.
 *
 * ⚠ 실행되는 턴의 이벤트는 아직 DB 에 다 오르지 않았을 수 있어 메모리의 세션을 먼저 본다.
 */
export const turnStarterOf = async (caller: ToolCaller, config: KernelConfig): Promise<string | undefined> =>
{
    const live = await liveIn(config, caller.sessionId);
    const events = live === undefined ? (await config.store.readEvents(caller.sessionId)).map((entry) => entry.event) : live.events.map((timed) => timed.event);
    const said = [...events].reverse().find((event) => event.kind === "user.said");

    return said?.kind === "user.said" ? speakerOf(said)?.userId : undefined;
};
