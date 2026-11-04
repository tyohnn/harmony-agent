import { Schema } from "effect";

/**
 * 세션에서 일어난 일 하나. 실물 세션과 녹취 재생이 같은 모양의 사건을 내고, 창은 이 사건만 보고 화면을 그린다.
 *
 * ⚠ **SDK 의 메시지를 그대로 쓰지 않는다.** SDK 의 메시지는 판이 오를 때마다 칸이 늘고 이름이 바뀐다. 창과 녹취가
 *    그 모양에 기대면 판을 올릴 때마다 녹취를 다시 떠야 한다. 커널이 SDK 의 메시지를 이 사건으로 옮기고, 원래의 메시지는
 *    녹취의 `raw` 칸에 함께 적어 둔다.
 * ⚠ 칸을 고치면 녹취를 읽지 못하게 된다. 칸을 더할 때는 `optionalKey` 로 더해 지난 녹취도 읽히게 한다.
 */
const Usage = Schema.Struct({
    input: Schema.Number,
    output: Schema.Number,
    cacheRead: Schema.Number,
    cacheWrite: Schema.Number,
});

const ToolInput = Schema.Record(Schema.String, Schema.Unknown);

export const Decision = Schema.Literals(["allow", "deny"]);

export type Decision = typeof Decision.Type;

export const SessionEvent = Schema.Union([
    /** SDK 가 세션을 열었다. 모델과 도구 목록은 SDK 가 알려 준 그대로다 */
    Schema.Struct({
        kind: Schema.Literal("session.started"),
        sessionId: Schema.String,
        model: Schema.String,
        cwd: Schema.String,
        tools: Schema.Array(Schema.String),
        permissionMode: Schema.String,
    }),
    Schema.Struct({
        kind: Schema.Literal("user.said"),
        text: Schema.String,
    }),
    /** 답의 글이 흘러나오는 조각. 같은 `messageId` · `index` 의 `assistant.text` 가 오면 그것이 정본이다 */
    Schema.Struct({
        kind: Schema.Literal("assistant.delta"),
        messageId: Schema.String,
        index: Schema.Number,
        text: Schema.String,
    }),
    Schema.Struct({
        kind: Schema.Literal("assistant.text"),
        messageId: Schema.String,
        index: Schema.Number,
        text: Schema.String,
    }),
    Schema.Struct({
        kind: Schema.Literal("tool.called"),
        toolUseId: Schema.String,
        name: Schema.String,
        input: ToolInput,
    }),
    Schema.Struct({
        kind: Schema.Literal("tool.returned"),
        toolUseId: Schema.String,
        output: Schema.String,
        isError: Schema.Boolean,
    }),
    /** 도구를 쓰기 전에 사람에게 묻는다. 답(`permission.answered`)이 올 때까지 세션이 멈춘다 */
    Schema.Struct({
        kind: Schema.Literal("permission.asked"),
        requestId: Schema.String,
        toolUseId: Schema.String,
        toolName: Schema.String,
        input: ToolInput,
    }),
    Schema.Struct({
        kind: Schema.Literal("permission.answered"),
        requestId: Schema.String,
        decision: Decision,
    }),
    /** 훅 하나가 불렸다. 입력은 SDK 가 넘긴 그대로다 */
    Schema.Struct({
        kind: Schema.Literal("hook"),
        name: Schema.String,
        input: Schema.Unknown,
    }),
    Schema.Struct({
        kind: Schema.Literal("session.finished"),
        subtype: Schema.String,
        isError: Schema.Boolean,
        costUsd: Schema.Number,
        durationMs: Schema.Number,
        turns: Schema.Number,
        usage: Usage,
        result: Schema.optionalKey(Schema.String),
    }),
    /**
     * 화면이 쓰지 않는 SDK 메시지(상태 · 재시도 · 하위 에이전트의 말 등). 녹취의 `raw` 에 원래 메시지가 남는다.
     * 흘러나오는 조각 중 글이 아닌 것은 너무 많아 이것으로도 적지 않는다.
     */
    Schema.Struct({
        kind: Schema.Literal("sdk.other"),
        type: Schema.String,
        subtype: Schema.optionalKey(Schema.String),
    }),
    /** 세션이 결과 없이 끝났다. SDK 를 띄우지 못했거나 녹취가 없을 때 온다 */
    Schema.Struct({
        kind: Schema.Literal("session.failed"),
        message: Schema.String,
    }),
]);

export type SessionEvent = typeof SessionEvent.Type;

/** 세션이 시작된 뒤 몇 ms 에 일어났는지를 붙인 사건. 창으로 가는 흐름과 녹취가 이 모양이다 */
export const TimedEvent = Schema.Struct({
    at: Schema.Number,
    event: SessionEvent,
});

export type TimedEvent = typeof TimedEvent.Type;

export const isTerminal = (event: SessionEvent): boolean =>
    event.kind === "session.finished" || event.kind === "session.failed";
