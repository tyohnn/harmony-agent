import { chainOf, nextRelay, turnRef, type RelayChain, type RelayVerdict } from "@os-playground/agents";
import type { Relay, SessionEvent, TurnOptions } from "@os-playground/session";

import type { KernelConfig } from "../config";
import { liveIn } from "../registry";
import type { ToolCaller } from "./registry";

/**
 * 말을 전하는 시스템 도구(`thread.open` · `thread.send` · `coordinator.send`)가 함께 쓰는 사슬(10c-4). 사람이 끼지 않은 채 에이전트끼리
 * 전하는 턴은 사람의 메시지 하나 뒤에 세 번까지다(도메인의 `nextRelay`).
 *
 * ⚠ **지금 턴이 선 사슬은 그 턴을 연 말에서 읽는다.** 연 말에 태그가 있으면 그 사슬을 잇고, 없으면(사람의 메시지 · 시계 · 웹훅) 그
 *    턴에서 새로 선다. 실행되는 턴은 메모리의 세션에, 아니면 DB 에 있다.
 * ⚠ **넘으면 보내지 않고 해요체로 거절만 한다(10c-5, 사람의 결정).** 10c-4 에는 받은편지함에도 한 번 알렸지만 제거했다. 거절 문구를 읽은 모델이
 *    지금까지의 결과를 그 세션의 답으로 남긴다.
 * ⚠ 전한 말은 보낸 턴의 선택한 것(모델 · 노력 · 권한 방식)을 그대로 담는다. 사람이 선택한 값이 사슬을 따라 간다.
 */
export interface TurnChain
{
    readonly chain: RelayChain;
    readonly options?: TurnOptions;
}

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

/** 그 세션의 지금 턴이 선 사슬과 그 턴의 선택한 것 */
export const turnChain = async (sessionId: string, config: KernelConfig): Promise<TurnChain> =>
{
    const said = (await eventsOf(sessionId, config)).flatMap((event) => (event.kind === "user.said" ? [event] : []));
    const opening = said.at(-1);

    return { chain: chainOf(opening, turnRef(sessionId, Math.max(said.length - 1, 0))), ...(opening?.options === undefined ? {} : { options: opening.options }) };
};

/** 전한 말의 태그 */
export const relayMark = (via: Relay["via"], from: { readonly instanceId: string; readonly name: string }, caller: ToolCaller, chain: RelayChain, threadId?: string): Relay => ({
    via,
    from,
    sessionId: caller.sessionId,
    ...(threadId === undefined ? {} : { threadId }),
    origin: chain.origin,
    hops: chain.hops,
});

/** 사슬이 상한을 넘었을 때 모델에게 돌려줄 문구. 모델이 거의 그대로 사람에게 옮기므로 해요체다 */
export const tooManyMessage = (verdict: Extract<RelayVerdict, { kind: "too_many" }>): string =>
    `에이전트끼리는 사람의 메시지 하나 뒤에 ${verdict.limit}번까지만 말을 전할 수 있어요. 보내지 않았어요. 지금까지의 결과는 이 세션의 답으로 남겨 주세요.`;

/** 한 번 더 전해도 되는지 확인한다. 넘으면 보내지 않고 모델에게 줄 거절 문구를 돌려준다 */
export const relayOrStop = async (caller: ToolCaller, config: KernelConfig): Promise<{ readonly ok: true; readonly chain: RelayChain; readonly options?: TurnOptions } | { readonly ok: false; readonly message: string }> =>
{
    const turn = await turnChain(caller.sessionId, config);
    const verdict = nextRelay(turn.chain);

    if (verdict.kind === "too_many")
    {
        return { ok: false, message: tooManyMessage(verdict) };
    }

    return { ok: true, chain: verdict.chain, ...(turn.options === undefined ? {} : { options: turn.options }) };
};
