import { Option, Schema } from "effect";

import { secureUrl, type AuthorizationServer, type OAuthRead } from "./oauth-discovery";

/**
 * 에이전트의 계정(`docs/decisions/2026-11-06-에이전트는-소유자가-앱에-등록한-제-계정으로-들어간다.md`). 사람이 아닌 배포된 에이전트가 앱에 제 이름의 계정을 갖는다.
 *
 * 1. **등록.** 조직 소유자가 「내 연결」로 맺은 자기 토큰을 처음 접근 토큰(RFC 7591 §3 의 initial access token)으로 실어 앱의 등록 끝점에 배포된 에이전트를
 *    등록한다. 비밀을 받지 않고 우리 창의 공개 키 주소(`jwks_uri`)를 건넨다. 앱은 그 배포된 에이전트를 소유자의 공간에 권한 없는 에이전트 구성원으로 세운다.
 * 2. **로그인.** 배포된 에이전트는 사람 없이, 커널이 우리 키로 서명한 증서로 토큰을 받는다. MCP OAuth Client Credentials 확장의 JWT 쪽이고
 *    (`grant_type=client_credentials` + `private_key_jwt`, RFC 7523 §2.2), 갱신 토큰은 받지 않는다. 끝나 가면 다시 서명한다.
 * 3. **권한.** 앱이 제 화면에서 정한다. 우리는 좁히지 않는다.
 * 4. **삭제.** 배포된 에이전트를 보관하거나 소유자가 등록을 거두면 등록할 때 받은 관리 토큰으로 앱의 등록을 삭제한다(RFC 7592).
 *
 * ⚠ **비밀은 오가지 않는다.** 등록 답에 `client_secret` 이 실려 와도 버린다. 우리가 받는 비밀은 등록을 관리하는 토큰 하나이고, 커널이 봉인한다.
 * ⚠ 증서의 `aud` 는 인가 서버의 issuer 다. 등록이 그 issuer 에 묶이므로, 메타데이터가 토큰 끝점을 다른 곳으로 적어도 증서는 그 인가 서버에서만 쓰인다.
 * ⚠ 이 파일은 순수 규칙만 둔다. 서명 · 주소 호출하기 · 봉인은 커널이 한다.
 */
export const CLIENT_CREDENTIALS = "client_credentials";

export const CLIENT_ASSERTION_TYPE = "urn:ietf:params:oauth:client-assertion-type:jwt-bearer";

export const PRIVATE_KEY_JWT = "private_key_jwt";

/** 증서의 수명. 한 번 쓰고 버린다 */
export const CLIENT_ASSERTION_TTL_SEC = 300;

/** 앱의 인가 서버가 에이전트의 계정을 받는가: 등록 끝점이 있고 토큰 끝점이 `private_key_jwt` 를 받는다 */
export const acceptsAgentClients = (server: Pick<AuthorizationServer, "registrationEndpoint" | "tokenEndpointAuthMethods">): boolean =>
    server.registrationEndpoint !== undefined && (server.tokenEndpointAuthMethods ?? []).includes(PRIVATE_KEY_JWT);

/**
 * 등록의 본문(RFC 7591). 이름 · 받을 grant · 클라이언트를 밝히는 법 · 공개 키 주소만 싣는다. 콜백 주소와 범위는 싣지 않는다. 사람이 동의할 화면이
 * 없고, 권한은 앱이 정한다.
 */
export const agentRegistrationRequest = (input: { readonly clientName: string; readonly jwksUri: string }) => ({
    client_name: input.clientName,
    grant_types: [CLIENT_CREDENTIALS],
    token_endpoint_auth_method: PRIVATE_KEY_JWT,
    token_endpoint_auth_signing_alg: "ES256",
    jwks_uri: input.jwksUri,
});

export interface AgentRegistration
{
    readonly clientId: string;
    /** 등록을 읽고 삭제할 때 싣는 토큰(RFC 7592). 앱이 주지 않으면 삭제는 우리 쪽 줄만 삭제한다 */
    readonly registrationAccessToken?: string;
    readonly registrationClientUri?: string;
}

const AgentRegistrationDocument = Schema.Struct({
    client_id: Schema.String,
    token_endpoint_auth_method: Schema.optionalKey(Schema.String),
    registration_access_token: Schema.optionalKey(Schema.String),
    registration_client_uri: Schema.optionalKey(Schema.String),
});

/**
 * 등록의 답을 읽는다. 앱이 클라이언트를 밝히는 법을 `private_key_jwt` 가 아닌 것으로 바꿔 적었으면 받지 않는다(그러면 비밀이 필요하다).
 *
 * ⚠ 관리 주소가 https 도 루프백도 아니면 관리 토큰과 함께 버린다. 그 주소로 토큰이 실려 나가기 때문이다.
 */
export const readAgentRegistration = (body: unknown): OAuthRead<AgentRegistration, "invalid" | "auth-method"> =>
{
    const decoded = Schema.decodeUnknownOption(AgentRegistrationDocument)(body);

    if (Option.isNone(decoded) || decoded.value.client_id === "")
    {
        return { ok: false, reason: "invalid" };
    }

    const document = decoded.value;

    if (document.token_endpoint_auth_method !== undefined && document.token_endpoint_auth_method !== PRIVATE_KEY_JWT)
    {
        return { ok: false, reason: "auth-method" };
    }

    const managed = document.registration_access_token !== undefined && document.registration_client_uri !== undefined && secureUrl(document.registration_client_uri)
        ? { registrationAccessToken: document.registration_access_token, registrationClientUri: document.registration_client_uri }
        : {};

    return { ok: true, value: { clientId: document.client_id, ...managed } };
};

/** 증서의 칸(RFC 7523 §3). 발급자와 주체가 모두 클라이언트 번호이고, 받는 이는 인가 서버의 issuer 다 */
export const clientAssertionClaims = (input: { readonly clientId: string; readonly issuer: string; readonly now: Date; readonly jti: string }): Readonly<Record<string, string | number>> =>
{
    const iat = Math.floor(input.now.getTime() / 1000);

    return { iss: input.clientId, sub: input.clientId, aud: input.issuer, iat, exp: iat + CLIENT_ASSERTION_TTL_SEC, jti: input.jti };
};

/** 토큰 끝점에 보낼 본문. `resource` 를 실어(RFC 8707) 그 앱 서버에만 쓰는 토큰을 받는다. 클라이언트 번호는 증서의 `sub` 가 밝힌다 */
export const clientCredentialsBody = (input: { readonly assertion: string; readonly resource: string; readonly scope?: string }): Readonly<Record<string, string>> => ({
    grant_type: CLIENT_CREDENTIALS,
    client_assertion_type: CLIENT_ASSERTION_TYPE,
    client_assertion: input.assertion,
    resource: input.resource,
    ...(input.scope === undefined ? {} : { scope: input.scope }),
});
