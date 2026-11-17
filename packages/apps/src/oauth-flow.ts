import { Option, Schema } from "effect";

import { loopbackUrl, type AuthorizationServer, type OAuthRead } from "./oauth-discovery";

/**
 * 원격 앱 서버의 OAuth 2.1 흐름(7b-2): 등록 선택 · 범위 · 인가 요청 · 콜백 확인 · 토큰 요청과 답 · 갱신 규칙. 모양은 MCP 인가 명세
 * (2026-07-28)를 따르고, 우리 셸은 비밀이 없는 공개 클라이언트(`token_endpoint_auth_method: "none"`)다.
 *
 * ⚠ **등록은 미리 받은 번호 → Client ID Metadata Document(CIMD) → 동적 등록(DCR) 차례로 선택한다.** 명세가 권하는 턴이다. CIMD 의
 *    `client_id` 는 경로가 있는 https 주소여야 해서, 셸이 http 로 실행된 로컬에서는 DCR 로 떨어진다. DCR 은 명세에서 「낡음」이지만 CIMD 를
 *    받지 않는 인가 서버를 위해 남아 있다.
 * ⚠ **PKCE 는 S256 하나이고, `resource` 는 인가 요청과 토큰 요청(갱신 포함)에 모두 담는다.** 인가 서버가 `resource` 를 몰라도 담는다.
 * ⚠ 이 파일은 순수 규칙만 둔다. 난수 · 해시 · 주소 호출하기는 커널이 한다.
 */
export type Registration =
    | { readonly kind: "pre-registered"; readonly clientId: string }
    | { readonly kind: "cimd"; readonly clientId: string }
    | { readonly kind: "dcr"; readonly endpoint: string }
    | { readonly kind: "none" };

const parse = (url: string): URL | undefined => (URL.canParse(url) ? new URL(url) : undefined);

/** CIMD 의 `client_id` 로 쓸 수 있는 주소인가. https 이고 경로가 있어야 한다(명세 「Client ID Metadata Documents」) */
export const validClientMetadataUrl = (url: string): boolean =>
{
    const parsed = parse(url);

    return parsed !== undefined && parsed.protocol === "https:" && parsed.pathname !== "/" && parsed.pathname !== "" && parsed.hash === "";
};

/**
 * 클라이언트 번호를 얻는 방법을 선택한다. 미리 받은 번호가 있으면 그것, 인가 서버가 CIMD 를 받고 우리 문서의 주소가 https 면 CIMD, 등록 끝점이
 * 있으면 DCR 이다. 어느 것도 없으면 `none` 이다(사람이 번호를 넣어야 한다).
 */
export const chooseRegistration = (server: AuthorizationServer, options: { readonly preRegisteredClientId?: string; readonly clientMetadataUrl?: string }): Registration =>
{
    if (options.preRegisteredClientId !== undefined && options.preRegisteredClientId !== "")
    {
        return { kind: "pre-registered", clientId: options.preRegisteredClientId };
    }

    if (server.clientIdMetadataDocument && options.clientMetadataUrl !== undefined && validClientMetadataUrl(options.clientMetadataUrl))
    {
        return { kind: "cimd", clientId: options.clientMetadataUrl };
    }

    return server.registrationEndpoint === undefined ? { kind: "none" } : { kind: "dcr", endpoint: server.registrationEndpoint };
};

const GRANT_TYPES = ["authorization_code", "refresh_token"];

/** 우리 셸의 CIMD 문서. `client_id` 는 이 문서가 서는 주소와 글자 그대로 같아야 한다 */
export const clientMetadataDocument = (input: { readonly clientId: string; readonly clientName: string; readonly clientUri: string; readonly redirectUris: ReadonlyArray<string> }) => ({
    client_id: input.clientId,
    client_name: input.clientName,
    client_uri: input.clientUri,
    redirect_uris: [...input.redirectUris],
    grant_types: GRANT_TYPES,
    response_types: ["code"],
    token_endpoint_auth_method: "none",
});

/**
 * 동적 등록(RFC 7591)의 본문. 명세는 `application_type` 을 꼭 적으라고 한다(OIDC 서버가 비우면 `web` 으로 보고 루프백 주소를 거절한다).
 * 루프백 콜백이면 `native`, 아니면 `web` 이다.
 */
export const registrationRequest = (input: { readonly clientName: string; readonly clientUri: string; readonly redirectUri: string; readonly scope?: string }) => ({
    client_name: input.clientName,
    client_uri: input.clientUri,
    redirect_uris: [input.redirectUri],
    grant_types: GRANT_TYPES,
    response_types: ["code"],
    token_endpoint_auth_method: "none",
    application_type: loopbackUrl(input.redirectUri) ? "native" : "web",
    ...(input.scope === undefined ? {} : { scope: input.scope }),
});

/** 토큰 끝점에서 클라이언트를 밝히는 법. 공개 클라이언트는 `none` 이고, 인가 서버가 비밀을 주었으면 그 방식을 따른다 */
export type ClientAuth = "none" | "client_secret_basic" | "client_secret_post";

export interface RegisteredClient
{
    readonly clientId: string;
    readonly clientSecret?: string;
    readonly auth: ClientAuth;
}

const RegistrationDocument = Schema.Struct({
    client_id: Schema.String,
    client_secret: Schema.optionalKey(Schema.String),
    token_endpoint_auth_method: Schema.optionalKey(Schema.String),
});

export const readRegistration = (body: unknown): OAuthRead<RegisteredClient, "invalid"> =>
{
    const decoded = Schema.decodeUnknownOption(RegistrationDocument)(body);

    if (Option.isNone(decoded) || decoded.value.client_id === "")
    {
        return { ok: false, reason: "invalid" };
    }

    const { client_id: clientId, client_secret: clientSecret, token_endpoint_auth_method: method } = decoded.value;
    const auth: ClientAuth = clientSecret === undefined ? "none" : method === "client_secret_post" ? "client_secret_post" : "client_secret_basic";

    return { ok: true, value: { clientId, ...(clientSecret === undefined ? {} : { clientSecret }), auth } };
};

const words = (scope: string | undefined): ReadonlyArray<string> => (scope ?? "").split(/\s+/).filter((word) => word !== "");

/** 범위 여럿을 겹치지 않게 잇는다. 턴은 처음 나온 대로다. 하나도 없으면 `undefined` 다 */
export const scopeUnion = (...scopes: ReadonlyArray<string | undefined>): string | undefined =>
{
    const joined = [...new Set(scopes.flatMap(words))].join(" ");

    return joined === "" ? undefined : joined;
};

/** 받은 범위가 필요한 범위를 모두 담는가 */
export const coversScope = (granted: string | undefined, required: string | undefined): boolean =>
{
    const have = new Set(words(granted));

    return words(required).every((word) => have.has(word));
};

/** 필요한 범위 가운데 받은 범위에 없는 것. 모두 담았으면 `undefined` 다 */
export const scopeShortfall = (granted: string | undefined, required: string | undefined): string | undefined =>
{
    const have = new Set(words(granted));

    return scopeUnion(words(required).filter((word) => !have.has(word)).join(" "));
};

/**
 * 처음 청할 범위(명세 「Scope Selection Strategy」). 401 도전의 `scope` 가 정본이고, 없으면 PRM 의 `scopes_supported` 전부, 그것도 없으면
 * 범위를 담지 않는다. 인가 서버가 `offline_access` 를 받으면 갱신 토큰을 받으려고 더한다(명세 「Refresh Tokens」의 MAY).
 *
 * ⚠ 다시 연결할 때는 지난번에 받은 범위와 더 필요하다고 들은 범위(`previous`)를 함께 청한다. 받았던 권한을 잃지 않게 하는 명세의 권고다.
 */
export const requestedScope = (input: { readonly challenge?: string; readonly scopesSupported?: ReadonlyArray<string>; readonly serverScopes?: ReadonlyArray<string>; readonly previous?: string }): string | undefined =>
{
    const base = input.challenge ?? (input.scopesSupported === undefined ? undefined : input.scopesSupported.join(" "));
    const offline = (input.serverScopes ?? []).includes("offline_access") ? "offline_access" : undefined;
    const joined = scopeUnion(input.previous, base);

    return joined === undefined ? undefined : scopeUnion(joined, offline);
};

/** 인가 요청의 주소. 사람의 브라우저가 이 주소로 간다 */
export const authorizationUrl = (server: AuthorizationServer, input: { readonly clientId: string; readonly redirectUri: string; readonly codeChallenge: string; readonly state: string; readonly resource: string; readonly scope?: string }): string =>
{
    const url = new URL(server.authorizationEndpoint);

    url.searchParams.set("response_type", "code");
    url.searchParams.set("client_id", input.clientId);
    url.searchParams.set("redirect_uri", input.redirectUri);
    url.searchParams.set("code_challenge", input.codeChallenge);
    url.searchParams.set("code_challenge_method", "S256");
    url.searchParams.set("state", input.state);
    url.searchParams.set("resource", input.resource);

    if (input.scope !== undefined)
    {
        url.searchParams.set("scope", input.scope);
    }

    return url.toString();
};

/** 글자를 하나씩 모두 비교한다. 앞에서 어긋난 위치로 걸린 시간이 달라지지 않게 한다 */
const sameText = (left: string, right: string): boolean =>
{
    let difference = left.length ^ right.length;

    for (let index = 0; index < Math.max(left.length, right.length); index += 1)
    {
        difference |= (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
    }

    return difference === 0;
};

export type CallbackFailure = "state" | "issuer" | "denied" | "invalid";

export interface CallbackParams
{
    readonly code?: string;
    readonly state?: string;
    readonly iss?: string;
    readonly error?: string;
}

/**
 * 인가 응답(콜백)을 확인한다. 순서가 규칙이다.
 *
 * 1. `state` 가 우리가 보낸 것과 같아야 한다. 다르면 다른 사람이 시작한 흐름이다(CSRF).
 * 2. `iss` 를 RFC 9207 §2.4 로 본다. 인가 서버가 `iss` 를 담는다고 했는데 없으면 버리고, 있으면 적어 둔 issuer 와 글자 그대로 비교한다.
 *    정규화(대소문자 · 기본 포트 · 끝의 `/`)를 하지 않는다.
 * 3. 그다음에야 `error` 를 본다. `iss` 가 어긋난 응답의 `error` 는 믿지도 보이지도 않는다(명세 「Authorization Response Validation」).
 */
export const readCallback = (params: CallbackParams, expected: { readonly state: string; readonly issuer: string; readonly issParameter: boolean }): OAuthRead<string, CallbackFailure> =>
{
    if (params.state === undefined || !sameText(params.state, expected.state))
    {
        return { ok: false, reason: "state" };
    }

    if (params.iss === undefined ? expected.issParameter : params.iss !== expected.issuer)
    {
        return { ok: false, reason: "issuer" };
    }

    if (params.error !== undefined)
    {
        return { ok: false, reason: "denied" };
    }

    return params.code === undefined || params.code === "" ? { ok: false, reason: "invalid" } : { ok: true, value: params.code };
};

/** 인가 코드를 토큰으로 바꾸는 요청의 본문(`application/x-www-form-urlencoded`) */
export const codeExchangeBody = (input: { readonly code: string; readonly codeVerifier: string; readonly redirectUri: string; readonly clientId: string; readonly resource: string }): Readonly<Record<string, string>> => ({
    grant_type: "authorization_code",
    code: input.code,
    code_verifier: input.codeVerifier,
    redirect_uri: input.redirectUri,
    client_id: input.clientId,
    resource: input.resource,
});

/** 토큰을 갱신하는 요청의 본문. 범위는 담지 않는다. 그러면 받았던 범위 그대로 준다(RFC 6749 §6) */
export const refreshBody = (input: { readonly refreshToken: string; readonly clientId: string; readonly resource: string }): Readonly<Record<string, string>> => ({
    grant_type: "refresh_token",
    refresh_token: input.refreshToken,
    client_id: input.clientId,
    resource: input.resource,
});

export interface AppTokens
{
    readonly accessToken: string;
    readonly refreshToken?: string;
    /** 접근 토큰이 끝나는 때(ISO). 인가 서버가 `expires_in` 을 주지 않으면 없다 */
    readonly expiresAt?: string;
    readonly scope?: string;
    /** `openid` 를 청했으면 인가 서버가 함께 준 ID 토큰. 사용자 번호(`sub`)만 읽고 금고에는 두지 않는다(`oauth-identity.ts`) */
    readonly idToken?: string;
}

const TokenDocument = Schema.Struct({
    access_token: Schema.String,
    token_type: Schema.String,
    expires_in: Schema.optionalKey(Schema.Number),
    refresh_token: Schema.optionalKey(Schema.String),
    scope: Schema.optionalKey(Schema.String),
    id_token: Schema.optionalKey(Schema.String),
});

/**
 * 토큰 끝점의 답을 읽는다. Bearer 만 받는다(DPoP 토큰은 증명을 지을 수 없어 쓰지 못한다).
 *
 * ⚠ 갱신의 답에 `refresh_token` 이 없으면 쓰던 갱신 토큰을 둔다. 공개 클라이언트에는 인가 서버가 갱신 토큰을 돌려 새로 주어야 하지만(명세
 * 「Token Theft」), 실행하지 않는 서버도 있다. `scope` 가 없으면 청했던 범위를 받은 것으로 본다(RFC 6749 §5.1).
 */
export const readTokens = (body: unknown, now: Date, previous: { readonly refreshToken?: string; readonly scope?: string } = {}): OAuthRead<AppTokens, "invalid" | "token-type"> =>
{
    const decoded = Schema.decodeUnknownOption(TokenDocument)(body);

    if (Option.isNone(decoded) || decoded.value.access_token === "")
    {
        return { ok: false, reason: "invalid" };
    }

    const document = decoded.value;

    if (document.token_type.toLowerCase() !== "bearer")
    {
        return { ok: false, reason: "token-type" };
    }

    const refreshToken = document.refresh_token ?? previous.refreshToken;
    const scope = document.scope ?? previous.scope;
    const expiresAt = document.expires_in === undefined || !Number.isFinite(document.expires_in) ? undefined : new Date(now.getTime() + document.expires_in * 1000).toISOString();

    return {
        ok: true,
        value: {
            accessToken: document.access_token,
            ...(refreshToken === undefined ? {} : { refreshToken }),
            ...(expiresAt === undefined ? {} : { expiresAt }),
            ...(scope === undefined ? {} : { scope }),
            ...(document.id_token === undefined || document.id_token === "" ? {} : { idToken: document.id_token }),
        },
    };
};

export type TokenError = "invalid-grant" | "invalid-client" | "temporary" | "rejected";

/**
 * 토큰 끝점이 거절한 이유. `invalid_grant` 는 갱신 토큰이 끝났거나 철회된 것이라 사람이 다시 연결해야 한다. 5xx 와 연결할 수 없음은 잠시의
 * 일이라 상태를 바꾸지 않는다.
 */
export const tokenErrorOf = (status: number, body: unknown): TokenError =>
{
    if (status >= 500 || status === 0 || status === 429)
    {
        return "temporary";
    }

    const error = typeof body === "object" && body !== null && "error" in body && typeof body.error === "string" ? body.error : "";

    return error === "invalid_grant" ? "invalid-grant" : error === "invalid_client" || error === "unauthorized_client" ? "invalid-client" : "rejected";
};

export type Freshness = "fresh" | "refresh" | "expired";

/**
 * 접근 토큰을 지금 써도 되는가. 끝나는 때가 `marginMs` 안으로 들어왔으면 갱신하고, 갱신 토큰이 없으면 끝날 때까지 쓰다가 끝나면 `expired` 다.
 * 끝나는 때를 모르면 401 이 올 때까지 쓴다.
 */
export const freshness = (tokens: Pick<AppTokens, "expiresAt" | "refreshToken">, now: Date, marginMs: number): Freshness =>
{
    if (tokens.expiresAt === undefined)
    {
        return "fresh";
    }

    const left = Date.parse(tokens.expiresAt) - now.getTime();

    if (left > marginMs)
    {
        return "fresh";
    }

    if (tokens.refreshToken !== undefined)
    {
        return "refresh";
    }

    return left > 0 ? "fresh" : "expired";
};
