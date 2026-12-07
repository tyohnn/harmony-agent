import { Schema } from "effect";

import { ConnectionInfoSchema } from "./connection";

/**
 * 앱 연결 목록(`GET /api/connections?for=me`)의 답. 서버의 첫 읽기(`app/(app)/apps/_lib`)와 화면(`ConnectionList`)이 함께 읽는다.
 *
 * ⚠ 클라이언트 모듈(`"use client"`)에 두면 서버가 값(Schema)을 읽을 수 없어 이 모듈에 둔다.
 */
/** 연결 하나의 상태(`ConnectionInfoSchema`)에 앱의 번호 · 이름이 붙는다. 연결 방식(`methods`)도 상태에 실려 온다 */
export const ConnectionRow = Schema.Struct({
    ...ConnectionInfoSchema.fields,
    appId: Schema.String,
    name: Schema.String,
    manageable: Schema.Boolean,
});

export type ConnectionRow = typeof ConnectionRow.Type;

export const ConnectionListing = Schema.Struct({ holder: Schema.String, rows: Schema.Array(ConnectionRow) });

export type ConnectionListing = typeof ConnectionListing.Type;
