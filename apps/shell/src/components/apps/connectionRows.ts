import { Schema } from "effect";

import { ConnectionInfoSchema } from "./connection";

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

/** 연결 하나의 상태(`ConnectionInfoSchema`)에 앱의 번호 · 이름과, 「내 연결」에서 조직 소유자에게만 서는 에이전트 계정이 붙는다. 키를 받는 앱의 방식(`methods`)도 상태에 담겨 온다 */
export const ConnectionRow = Schema.Struct({
    ...ConnectionInfoSchema.fields,
    appId: Schema.String,
    name: Schema.String,
    manageable: Schema.Boolean,
    agents: Schema.optionalKey(Accounts),
});

export type ConnectionRow = typeof ConnectionRow.Type;

export const ConnectionListing = Schema.Struct({ holder: Schema.String, rows: Schema.Array(ConnectionRow) });

export type ConnectionListing = typeof ConnectionListing.Type;
