import { createHash, randomBytes } from "node:crypto";

import { readRegistration, registrationRequest, type RegisteredClient } from "@os-playground/apps";
import { Schema } from "effect";

import { TokenSecrets } from "./credentials";
import { postJson } from "./http";

/**
 * 인가 코드 흐름의 공용 조각: 클라이언트 이름 · 흐름의 수명 · 봉인해 두는 흐름의 모양 · PKCE · 동적 등록 · 콜백 뒤에 돌아갈 곳. 조직의 앱 연결(`connect.ts`)과
 * 콘솔의 커넥터 연결(`../connector-auth.ts`)이 함께 쓴다. 둘이 서로를 부르지 않게 따로 둔다.
 */
export const FLOW_TTL_MS = 10 * 60 * 1000;

export const CLIENT_NAME = "OS Playground";

/** 봉인해 두는 진행 중인 흐름. 커넥터의 연결(`connector-auth.ts`)도 같은 모양을 쓴다 */
export const PendingFlow = Schema.Struct({
    state: Schema.String,
    codeVerifier: Schema.String,
    issuer: Schema.String,
    issParameter: Schema.Boolean,
    redirectUri: Schema.String,
    resource: Schema.String,
    scope: Schema.optionalKey(Schema.String),
    clientId: Schema.String,
    clientSecret: Schema.optionalKey(Schema.String),
    clientAuth: TokenSecrets.fields.clientAuth,
    registration: TokenSecrets.fields.registration,
    tokenEndpoint: Schema.String,
    revocationEndpoint: Schema.optionalKey(Schema.String),
    returnTo: Schema.String,
    startedAt: Schema.String,
});

export type PendingFlow = typeof PendingFlow.Type;

/** PKCE 의 code_verifier(43자)와 S256 의 code_challenge(RFC 7636 §4.1 · §4.2) */
export const pkcePair = (): { readonly verifier: string; readonly challenge: string } =>
{
    const verifier = randomBytes(32).toString("base64url");

    return { verifier, challenge: challengeOf(verifier) };
};

export const challengeOf = (verifier: string): string => createHash("sha256").update(verifier, "ascii").digest("base64url");

/** 콜백 뒤에 돌아갈 곳. 이 창 안의 경로만 받는다(열린 넘겨주기를 막는다) */
export const safeReturnTo = (given: string | undefined, fallback = "/apps"): string =>
    given !== undefined && given.startsWith("/") && !given.startsWith("//") && !given.includes("\\") ? given : fallback;

/**
 * 동적 등록(RFC 7591). 연결을 시작할 때마다 새로 등록한다.
 *
 * ⚠ 지난번에 받은 번호를 다시 쓰지 않는다. 인가 서버가 그 번호를 잊으면(지웠거나 다시 떴거나) 인가 화면이 `invalid_request` 로 멈추는데, 그 화면은
 *    우리 콜백으로 돌아오지 않아 커널이 알아챌 길이 없다. 새로 등록하면 다시 연결하기 한 번으로 풀린다. 등록이 쌓이는 값은 치른다.
 */
export const registerClient = async (endpoint: string, input: { readonly clientUri: string; readonly redirectUri: string; readonly scope?: string }): Promise<RegisteredClient | undefined> =>
{
    const answer = await postJson(endpoint, registrationRequest({ clientName: CLIENT_NAME, ...input }));
    const read = answer.status === 200 || answer.status === 201 ? readRegistration(answer.body) : undefined;

    return read?.ok === true ? read.value : undefined;
};
