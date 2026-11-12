import { Schema } from "effect";

/**
 * 앱 연결 목록(`GET /api/connections?for=`)의 답과 에이전트 계정의 모양. 서버의 첫 읽기(`app/(app)/apps/_lib`)와 화면(`ConnectionList` · `AgentAccounts`)이 함께 읽는다.
 *
 * ⚠ 클라이언트 모듈(`"use client"`)에 두면 서버가 값(Schema)을 읽을 수 없어 이 모듈에 둔다.
 */
export const Accounts = Schema.Struct({
    manageUrl: Schema.optionalKey(Schema.String),
    ready: Schema.Boolean,
    agents: Schema.Array(Schema.Struct({
        deploymentId: Schema.String,
        name: Schema.String,
        state: Schema.Literals(["registered", "not-registered", "needs-reregister"]),
        scope: Schema.optionalKey(Schema.String),
    })),
});

export type Accounts = typeof Accounts.Type;

export const ConnectionRow = Schema.Struct({
    appId: Schema.String,
    name: Schema.String,
    state: Schema.Literals(["not-connected", "connected", "needs-reconnect"]),
    protected: Schema.Boolean,
    reason: Schema.optionalKey(Schema.String),
    manageable: Schema.Boolean,
    account: Schema.optionalKey(Schema.Struct({ id: Schema.String, label: Schema.String })),
    agents: Schema.optionalKey(Accounts),
    missingScope: Schema.optionalKey(Schema.String),
    blockedTools: Schema.optionalKey(Schema.Array(Schema.String)),
});

export type ConnectionRow = typeof ConnectionRow.Type;

export const ConnectionListing = Schema.Struct({ holder: Schema.String, rows: Schema.Array(ConnectionRow) });

export type ConnectionListing = typeof ConnectionListing.Type;
