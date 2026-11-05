import type { AgentConfig } from "@os-playground/agents";
import { modelById, type ChannelInbound, type SessionEvent, type SpeakerRef, type TurnOptions } from "@os-playground/session";

/**
 * 차례가 돌 모델 · 노력 · 권한 방식(`TurnOptions`)을 정한다.
 *
 * ⚠ **깨운 차례는 그 세션이 이미 쓰던 고를 것을 그대로 이어 쓴다(사람의 결정).** 스레드 끝 알림 · 에이전트가 전한 말 · 일정 · 웹훅 · 앱 이벤트처럼
 *    사람이 보내지 않은 말로 시작한 차례는 그 세션의 지난 차례(마지막 `user.said`)의 고를 것을 쓰고, 지난 차례가 없으면 말에 실려 온 것(전한 말은
 *    보낸 차례의 고른 것), 그것도 없으면 그 배포의 정의(`model`)를 쓴다. 같은 세션인데 모델이 바뀌면 프롬프트 캐시를 쓰지 못한다.
 * ⚠ 사람이 보낸 말(창의 `by` · 채널에 남긴 `inbound`)은 사람이 고른 것이 먼저이고, 고르지 않았으면 같은 순서로 잇는다.
 * ⚠ 정한 고를 것은 그 차례의 `user.said` 에 적는다. 그래야 다음에 깨운 차례가 실제로 돈 고를 것을 읽는다.
 */
export interface TurnMessage
{
    readonly options?: TurnOptions;
    readonly by?: SpeakerRef;
    readonly inbound?: ChannelInbound;
}

/** 그 세션의 지난 차례가 돈 고를 것. 고를 것을 적은 마지막 `user.said` 다 */
export const lastTurnOptions = (events: ReadonlyArray<SessionEvent>): TurnOptions | undefined =>
    events.reduce<TurnOptions | undefined>((found, event) => (event.kind === "user.said" && event.options !== undefined ? event.options : found), undefined);

/**
 * 배포의 정의가 고른 모델과 노력. 정의가 없으면(배포 없는 세션) `undefined` 다.
 *
 * ⚠ 고를 것의 모델은 입력칸 목록의 열쇠(`opus-5.5`)이고 정의의 모델은 SDK 의 이름(`claude-opus-5-5`)이라 목록에서 찾아 옮긴다. 목록에 없는 이름이면
 *    모델은 비워 커널의 기본 모델(`KERNEL_MODEL`)로 돈다.
 */
export const definitionTurnOptions = (definition: AgentConfig | undefined): TurnOptions | undefined =>
{
    if (definition === undefined)
    {
        return undefined;
    }

    const model = modelById(definition.model.id)?.key;
    const options: TurnOptions = { ...(model === undefined ? {} : { model }), ...(definition.model.effort === undefined ? {} : { effort: definition.model.effort }) };

    return Object.keys(options).length === 0 ? undefined : options;
};

/** 이번 차례가 돌 고를 것 */
export const turnOptionsFor = (events: ReadonlyArray<SessionEvent>, message: TurnMessage, definition: AgentConfig | undefined): TurnOptions | undefined =>
{
    const human = message.by !== undefined || message.inbound?.person !== undefined;
    const last = lastTurnOptions(events);

    return (human ? message.options ?? last : last ?? message.options) ?? definitionTurnOptions(definition);
};
