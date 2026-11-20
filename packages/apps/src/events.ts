/**
 * 앱의 MCP Events 구독(8b). 앱의 MCP 서버가 이벤트를 내면 우리 창이 그 이벤트로 에이전트를 실행한다. 구독은 프로젝트의 앱 이벤트 트리거 줄이 갖는다
 * (2026-11-18, `@os-playground/agents` 의 `project-trigger.ts`).
 *
 * 모양은 MCP Events 초안(SEP-3415, 프로토콜 2026-07-28)과 ChatGPT 의 「MCP Events」 문서를 따른다.
 *
 * | 차례 | 누가 | 무엇 |
 * |---|---|---|
 * | 1 | 창 → 앱 | `initialize` 의 능력에서 `events`(ChatGPT) 나 `extensions["io.modelcontextprotocol/events"]`(SEP) 를 본다 |
 * | 2 | 창 → 앱 | `events/list` 로 이벤트의 이름을 읽는다. 웹훅으로 받을 수 있는 것만 선택한다 |
 * | 3 | 창 → 앱 | 이름마다 `events/subscribe` 를 보낸다. 콜백 주소와 우리가 만든 `whsec_` 비밀을 싣는다 |
 * | 4 | 앱 → 창 | 구독을 받기 전에 콜백으로 확인 요청(`type: "verification"`)을 서명해 보내고, 창은 `challenge` 를 그대로 돌려준다 |
 * | 5 | 앱 → 창 | 이벤트마다 Standard Webhooks 로 서명한 POST 를 보낸다. 창은 서명을 확인하고 그 줄의 에이전트를 실행한다 |
 *
 * ⚠ **받는 길은 웹훅 하나다.** 초안의 poll(`events/poll`) · push(`events/stream`) 는 짓지 않았다. 창은 서버라서 콜백을 열 수 있고,
 *    ChatGPT 도 웹훅만 받는다. 그래서 ChatGPT 에 붙이던 앱 서버가 고치지 않고 여기서도 실행된다.
 * ⚠ **이벤트의 data 는 말에 넣지 않는다.** 앱이 보낸 자료이지 사람의 지시가 아니다. 말은 그 트리거 줄의 말이고 data 는 파일로 붙인다.
 * ⚠ 이 파일은 순수 규칙만 둔다. 앱 서버를 호출하고 서명을 확인하는 일은 커널이 한다(`packages/kernel/src/trigger-app-events.ts` · `app-events-client.ts`).
 */
export const EVENTS_EXTENSION = "io.modelcontextprotocol/events";

/**
 * 실행 기록에 남기는 「무엇이 실행했나」. 앱을 삭제한 뒤에도 기록이 읽히도록 앱의 이름을 함께 둔다.
 *
 * ⚠ 고용한 에이전트의 앱 이벤트 구독(2026-11-18 에 걷었다)이 남긴 옛 실행 기록을 읽을 때만 쓴다
 */
export interface AppEventSource
{
    readonly type: "app_event";
    readonly appId: string;
    readonly appName: string;
    readonly event: string;
    readonly subscriptionId: string;
}

export interface ListedEvent
{
    readonly name: string;
    readonly description?: string;
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

const EVENT_NAME = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/;

export const validEventName = (name: string): boolean => EVENT_NAME.test(name);

/** `events/list` 의 답에서 웹훅으로 받을 수 있는 이벤트만 선택한다. 이름이 바르지 않거나 모양이 틀린 줄은 버린다 */
export const readEventList = (result: unknown): ReadonlyArray<ListedEvent> =>
{
    const events = isRecord(result) && Array.isArray(result.events) ? result.events : [];

    return events.flatMap((event: unknown): ReadonlyArray<ListedEvent> =>
    {
        if (!isRecord(event) || typeof event.name !== "string" || !validEventName(event.name) || !Array.isArray(event.delivery) || !event.delivery.includes("webhook"))
        {
            return [];
        }

        return [{ name: event.name, ...(typeof event.description === "string" && event.description !== "" ? { description: event.description } : {}) }];
    });
};

/** 서버가 이벤트를 낸다고 알렸는지. ChatGPT 는 능력의 `events` 를, SEP-3415 는 `extensions` 의 키를 읽는다. 둘 다 받는다 */
export const hasEventsCapability = (capabilities: unknown): boolean =>
    isRecord(capabilities) && (isRecord(capabilities.events) || (isRecord(capabilities.extensions) && isRecord(capabilities.extensions[EVENTS_EXTENSION])));

/**
 * `events/subscribe` 의 매개변수. 지난 이벤트는 받지 않고(`cursor: null`) 끝나는 때를 두지 않는다(`ttlMs: null`).
 *
 * ⚠ 끝나는 때를 두지 않는 것은 다시 구독하는 일(refresh)을 아직 짓지 않아서다. 서버가 끝나는 때를 주면 그 뒤에는 이벤트가 오지 않는다.
 */
export const subscribeParams = (name: string, url: string, secret: string) => ({
    name,
    arguments: {},
    delivery: { mode: "webhook" as const, url, secret },
    cursor: null,
    ttlMs: null,
});

/** `events/unsubscribe` 의 매개변수. 구독 번호가 아니라 같은 이름 · 인자 · 콜백 주소로 구독을 가리키고, 비밀은 싣지 않는다 */
export const unsubscribeParams = (name: string, url: string) => ({ name, arguments: {}, delivery: { mode: "webhook" as const, url } });


export type SubscribeFailure = "callback" | "invalid" | "unknown-event" | "forbidden" | "unsupported" | "rejected";

/**
 * 구독을 거절한 JSON-RPC 오류의 이유.
 *
 * | 번호 | 이름 | 이유 |
 * |---|---|---|
 * | -32015 · -32027 | CallbackEndpointError | 콜백 확인에 실패했다. ChatGPT 문서는 -32015, SEP-3415 는 -32027(임시 번호)이다 |
 * | -32602 | InvalidParams | 비밀의 길이 · 콜백 주소 · 인자가 맞지 않는다 |
 * | -32023 | NotFound | 없는 이벤트이다 |
 * | -32024 | Forbidden | 이 주체에게 허용하지 않는다 |
 * | -32026 · -32601 | Unsupported · Method not found | 이벤트를 내지 않는 서버이거나 이벤트의 모양이 바뀌었다 |
 */
export const subscribeFailureOf = (code: number | undefined): SubscribeFailure =>
{
    switch (code)
    {
        case -32015:
        case -32027:
            return "callback";
        case -32602:
            return "invalid";
        case -32023:
            return "unknown-event";
        case -32024:
            return "forbidden";
        case -32026:
        case -32601:
            return "unsupported";
        default:
            return "rejected";
    }
};

export type ChosenEvents =
    | { readonly ok: true; readonly names: ReadonlyArray<string> }
    | { readonly ok: false; readonly reason: "empty" | "unknown"; readonly unknown: ReadonlyArray<string> };

/** 사람이 선택한 이벤트의 이름. 앱이 낸 차례대로 겹치지 않게 두고, 앱이 내지 않는 이름이 있으면 거절한다 */
export const chooseEvents = (chosen: ReadonlyArray<string>, listed: ReadonlyArray<ListedEvent>): ChosenEvents =>
{
    const unknown = chosen.filter((name) => !listed.some((event) => event.name === name));

    if (unknown.length > 0)
    {
        return { ok: false, reason: "unknown", unknown: [...new Set(unknown)] };
    }

    const names = listed.map((event) => event.name).filter((name) => chosen.includes(name));

    return names.length === 0 ? { ok: false, reason: "empty", unknown: [] } : { ok: true, names };
};

export type Incoming =
    | { readonly kind: "verification"; readonly challenge: string }
    | { readonly kind: "event"; readonly eventId: string; readonly name: string; readonly timestamp: string }
    | { readonly kind: "control"; readonly type: "gap" | "terminated" }
    | { readonly kind: "malformed" };

const nonEmpty = (value: unknown): value is string => typeof value === "string" && value !== "";

/**
 * 콜백이 받은 본문을 읽는다. `type` 이 `verification` 이면 확인 요청, `type` 이 없으면 이벤트, `gap` · `terminated` 는 초안의 제어
 * 알림이다. 서명은 이 함수를 호출하기 전에 받은 바이트 그대로 확인한다.
 */
export const readIncoming = (body: string): Incoming =>
{
    let parsed: unknown;

    try
    {
        parsed = JSON.parse(body);
    }
    catch
    {
        return { kind: "malformed" };
    }

    if (!isRecord(parsed))
    {
        return { kind: "malformed" };
    }

    if (parsed.type === "verification")
    {
        return nonEmpty(parsed.challenge) ? { kind: "verification", challenge: parsed.challenge } : { kind: "malformed" };
    }

    if (parsed.type === "gap" || parsed.type === "terminated")
    {
        return { kind: "control", type: parsed.type };
    }

    if (parsed.type !== undefined || !nonEmpty(parsed.eventId) || !nonEmpty(parsed.name) || !nonEmpty(parsed.timestamp))
    {
        return { kind: "malformed" };
    }

    return { kind: "event", eventId: parsed.eventId, name: parsed.name, timestamp: parsed.timestamp };
};

/** 확인 요청의 답. 받은 `challenge` 를 그대로 돌려준다 */
export const challengeReply = (challenge: string): { readonly challenge: string } => ({ challenge });
