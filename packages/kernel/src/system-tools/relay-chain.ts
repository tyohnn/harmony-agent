import { speakerOf, type Relay, type SessionEvent, type SpeakerRef, type TurnOptions } from "@os-playground/session";

import type { KernelConfig } from "../config";
import { liveIn } from "../registry";
import type { ToolCaller } from "./registry";

/**
 * 말을 전하는 시스템 도구(`thread.open` · `thread.send` · `coordinator.send` · 작업 도구)가 함께 쓰는 꼬리표와 선택한 것(10c-4).
 *
 * ⚠ **사람의 메시지 뒤 세 번의 상한(`RELAY_LIMIT`)과 사슬은 걷었다(2026-11-23, 사람의 결정).** 말이 오가는 고리는 깨우는 규칙이 구조로 막는다:
 *    스레드에 쓴 말은 그 스레드의 에이전트만 실행하고, 보고는 한 방향이며, 그 보고에 코디네이터가 쓴 답은 아무도 실행하지 않는다
 *    (`docs/decisions/2026-11-23-프로젝트는-보드이고-에이전트는-작업을-담당해-작업-스레드에서-일한다.md`). 일이 오가는 횟수에는 한도를 두지 않는다.
 * ⚠ 전한 말은 보낸 턴의 선택한 것(모델 · 노력 · 권한 방식)을 그대로 싣는다. 사람이 선택한 값이 전한 말을 따라 간다.
 */

/** 그 조직의 그 세션의 이벤트. 실행되는 세션은 메모리에서, 아니면 DB 에서 읽는다. 다른 조직의 세션이면 빈 목록이다 */
const eventsOf = async (sessionId: string, config: KernelConfig): Promise<ReadonlyArray<SessionEvent>> =>
{
    const running = await liveIn(config, sessionId);

    if (running !== undefined)
    {
        return running.events.map((timed) => timed.event);
    }

    return (await config.store.getSession(config.tenantId, sessionId)) === undefined ? [] : (await config.store.readEvents(sessionId)).map((entry) => entry.event);
};

/** 그 세션의 지금 턴을 연 말이 실은 선택한 것. 없으면 `undefined` 다 */
export const turnOptions = async (sessionId: string, config: KernelConfig): Promise<TurnOptions | undefined> =>
{
    const opening = (await eventsOf(sessionId, config)).flatMap((event) => (event.kind === "user.said" ? [event] : [])).at(-1);

    return opening?.options;
};

/**
 * 호출한 세션의 지금 턴을 말한 사람. 지금 턴을 연 말이 전한 말이 아니고 말한 사람(창의 보낸 이 · 채널에 남긴 사람)이 있으면 그 사람이다.
 * `thread.open` 과 담당하기(`task.claim`, 2026-11-23)가 새 스레드의 첫 말 꼬리표에 맡긴 사람(`onBehalfOf`)으로 싣는다.
 * ⚠ 전한 말은 맡긴 사람(`relay.onBehalfOf`)이 실려 있어도 사람이 말한 턴이 아니다. 맡은 에이전트가 자기 스레드를 열거나 다시 맡기지 못한다.
 */
export const turnPerson = async (sessionId: string, config: KernelConfig): Promise<SpeakerRef | undefined> =>
{
    const said = [...await eventsOf(sessionId, config)].reverse().find((event) => event.kind === "user.said");

    return said?.kind === "user.said" && said.relay === undefined ? speakerOf(said) : undefined;
};

/** 전한 말의 꼬리표 */
export const relayMark = (via: Relay["via"], from: { readonly instanceId: string; readonly name: string }, caller: ToolCaller, threadId?: string): Relay => ({
    via,
    from,
    sessionId: caller.sessionId,
    ...(threadId === undefined ? {} : { threadId }),
});
