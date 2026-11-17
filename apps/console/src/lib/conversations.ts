import { Schema } from "effect";

/**
 * 콘솔의 공유된 세션 답(7d-3). 커널의 `SharedConversations` 를 화면에 필요한 칸만 읽는다.
 */
export const MessageView = Schema.Union([
    Schema.Struct({ role: Schema.Literal("user"), text: Schema.String, at: Schema.Number }),
    Schema.Struct({ role: Schema.Literal("assistant"), text: Schema.String, at: Schema.Number }),
    Schema.Struct({
        role: Schema.Literal("tool"),
        tool_use_id: Schema.String,
        tool: Schema.String,
        input: Schema.Record(Schema.String, Schema.Unknown),
        output: Schema.optionalKey(Schema.String),
        is_error: Schema.optionalKey(Schema.Boolean),
        at: Schema.Number,
    }),
]);

export type MessageView = typeof MessageView.Type;

export const SharedSessionView = Schema.Struct({
    session_id: Schema.String,
    started_at: Schema.String,
    org: Schema.String,
    person: Schema.optionalKey(Schema.String),
    agent: Schema.optionalKey(Schema.String),
    messages: Schema.Array(MessageView),
});

export type SharedSessionView = typeof SharedSessionView.Type;

export const ConversationsView = Schema.Struct({
    appId: Schema.String,
    installs: Schema.Number,
    sharing: Schema.Number,
    insights: Schema.Struct({
        sessions: Schema.Number,
        orgs: Schema.Number,
        userTurns: Schema.Number,
        toolCalls: Schema.Number,
        failedCalls: Schema.Number,
        tools: Schema.Array(Schema.Struct({ tool: Schema.String, calls: Schema.Number, failures: Schema.Number })),
        firstPrompts: Schema.Array(Schema.Struct({ sessionId: Schema.String, org: Schema.String, text: Schema.String })),
    }),
    sessions: Schema.Array(SharedSessionView),
});

export type ConversationsView = typeof ConversationsView.Type;

/** 메시지 한 줄의 헤더. 사람 · 답 · 도구 이름과 실패 */
export const messageHead = (message: MessageView): string =>
    message.role === "user" ? "사람" : message.role === "assistant" ? "답" : `도구 · ${message.tool}${message.is_error === true ? " · 실패" : ""}`;

/** 메시지 한 줄의 텍스트. 도구는 넣은 값과 결과를 한 줄씩 */
export const messageBody = (message: MessageView): string =>
    message.role === "tool" ? `입력 ${JSON.stringify(message.input)}${message.output === undefined ? "" : `\n결과 ${message.output}`}` : message.text; // ux-writing: 개발자 콘솔이 도구 호출의 원문을 그대로 보인다
