import { Option, Schema } from "effect";

/**
 * 원격 앱 서버의 OAuth 2.1 발견(7b-2). 모양은 MCP 인가 명세(2026-07-28)를 따른다.
 *
 * | 차례 | 무엇 | 근거 |
 * |---|---|---|
 * | 1 | 토큰 없이 호출한 요청의 401 에서 `WWW-Authenticate: Bearer resource_metadata="…", scope="…"` 를 읽는다 | RFC 6750 §3 · RFC 9728 §5.1 |
 * | 2 | 보호 자원 메타데이터(PRM)를 머리가 준 주소에서, 없으면 경로를 끼운 주소 → 뿌리 주소 차례로 읽는다 | 명세 「Protected Resource Metadata Discovery」 |
 * | 3 | PRM 의 `resource` 가 앱 서버의 주소를 덮는지 보고, `authorization_servers` 의 첫 인가 서버를 선택한다 | RFC 9728 §3.3 · §7.6 |
 * | 4 | 인가 서버 메타데이터를 OAuth(경로 끼움) → OIDC(경로 끼움) → OIDC(경로 덧붙임) 차례로 읽는다 | RFC 8414 §3.1 · §5 |
 * | 5 | 메타데이터의 `issuer` 가 주소를 지은 issuer 와 글자 그대로 같은지, `S256` 을 받는지, 끝점이 https 인지 본다 | RFC 8414 §3.3 · 명세 「Authorization Code Protection」 |
 *
 * ⚠ **http 는 루프백(localhost · 127.0.0.1 · [::1])만 받는다.** 명세는 인가 서버의 끝점을 모두 https 로 두라고 한다. 본보기 앱의 시험용 인가
 *    서버가 같은 컴퓨터에서 실행되기 때문에 루프백만 예외로 둔다.
 * ⚠ 이 파일은 순수 규칙만 둔다. 주소를 호출하는 일은 커널이 한다(`packages/kernel/src/app-auth/`).
 */
export interface BearerChallenge
{
    readonly resourceMetadata?: string;
    readonly scope?: string;
    readonly error?: string;
    readonly errorDescription?: string;
}

const TOKEN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+/;

const readQuoted = (text: string, start: number): { readonly value: string; readonly end: number } =>
{
    let value = "";
    let index = start + 1;

    while (index < text.length && text[index] !== "\"")
    {
        if (text[index] === "\\" && index + 1 < text.length)
        {
            index += 1;
        }

        value += text[index];
        index += 1;
    }

    return { value, end: index + 1 };
};

/**
 * `WWW-Authenticate` 에서 첫 `Bearer` 도전의 매개변수를 읽는다. 다른 방식(`Basic` · `DPoP`)의 도전과 섞여 와도 된다. `Bearer` 가 없으면
 * `undefined` 다.
 *
 * ⚠ 따옴표 안의 쉼표와 `\"` 를 지킨다. 매개변수 이름은 대소문자를 가리지 않는다(RFC 9110 §11.2).
 */
export const parseBearerChallenge = (header: string | null | undefined): BearerChallenge | undefined =>
{
    if (header === null || header === undefined)
    {
        return undefined;
    }

    const params: Record<string, string> = {};
    let scheme: string | undefined;
    let found = false;
    let index = 0;

    while (index < header.length)
    {
        const rest = header.slice(index);
        const gap = /^[\s,]+/.exec(rest);

        if (gap !== null)
        {
            index += gap[0].length;
            continue;
        }

        const token = TOKEN.exec(rest);

        if (token === null)
        {
            index += 1;
            continue;
        }

        index += token[0].length;

        const after = /^\s*=\s*/.exec(header.slice(index));

        if (after === null || header[index + after[0].length] === "=")
        {
            // 매개변수가 아니라 새 방식의 이름이다(token68 의 끝 `=` 는 매개변수가 아니다)
            scheme = token[0].toLowerCase();
            found ||= scheme === "bearer";

            if (found && scheme !== "bearer")
            {
                break;
            }

            continue;
        }

        index += after[0].length;

        // 따옴표가 없는 값은 쉼표나 빈칸까지 읽는다. 주소를 따옴표 없이 적는 서버도 있다
        const bare = /^[^\s,]+/.exec(header.slice(index))?.[0] ?? "";
        const read = header[index] === "\"" ? readQuoted(header, index) : { value: bare, end: index + bare.length };

        index = read.end;

        if (scheme === "bearer")
        {
            params[token[0].toLowerCase()] ??= read.value;
        }
    }

    if (!found)
    {
        return undefined;
    }

    return {
        ...(params.resource_metadata === undefined ? {} : { resourceMetadata: params.resource_metadata }),
        ...(params.scope === undefined || params.scope.trim() === "" ? {} : { scope: params.scope.trim() }),
        ...(params.error === undefined ? {} : { error: params.error }),
        ...(params.error_description === undefined ? {} : { errorDescription: params.error_description }),
    };
};

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

const parse = (url: string): URL | undefined => (URL.canParse(url) ? new URL(url) : undefined);

/** https 이거나 루프백의 http 인가. 인가 서버의 끝점과 메타데이터 주소에 쓴다 */
export const secureUrl = (url: string): boolean =>
{
    const parsed = parse(url);

    return parsed !== undefined && parsed.hash === "" && (parsed.protocol === "https:" || (parsed.protocol === "http:" && LOOPBACK.has(parsed.hostname)));
};

/** 루프백 주소인가. 동적 등록의 `application_type`(`native` · `web`)을 선택할 때 쓴다 */
export const loopbackUrl = (url: string): boolean => LOOPBACK.has(parse(url)?.hostname ?? "");

/**
 * 앱 서버의 정준 주소(RFC 8707 §2). 스킴과 호스트는 소문자, 조각(`#…`)은 빼고, 경로 끝의 `/` 는 뗀다. 읽지 못하면 `undefined` 다.
 *
 * ⚠ 이 주소가 토큰을 쓸 곳(`resource`)이다. 설치한 앱의 서버 주소가 바뀌면 금고의 토큰을 그 주소로 보내지 않는다.
 */
export const canonicalResource = (url: string): string | undefined =>
{
    const parsed = parse(url);

    if (parsed === undefined || (parsed.protocol !== "https:" && parsed.protocol !== "http:"))
    {
        return undefined;
    }

    const path = parsed.pathname.replace(/\/+$/, "");

    return `${parsed.protocol}//${parsed.host}${path}${parsed.search}`;
};

/**
 * `resource` 가 앱 서버의 주소를 덮는가. 같은 주소이거나, 같은 출처에서 경로가 마디 단위로 앞을 이룰 때 덮는다
 * (`https://mcp.example.com` 은 `https://mcp.example.com/mcp` 를 덮는다).
 */
export const resourceCovers = (resource: string, serverUrl: string): boolean =>
{
    const given = canonicalResource(resource);
    const server = canonicalResource(serverUrl);

    if (given === undefined || server === undefined)
    {
        return false;
    }

    return given === server || server.startsWith(`${given}/`);
};

/**
 * 보호 자원 메타데이터를 찾을 주소. 머리가 준 주소가 있으면 그것 하나이고, 없으면 경로를 끼운 주소와 뿌리 주소다.
 *
 * `https://example.com/public/mcp` → `https://example.com/.well-known/oauth-protected-resource/public/mcp`, 그다음
 * `https://example.com/.well-known/oauth-protected-resource`.
 */
export const protectedResourceMetadataUrls = (serverUrl: string, fromHeader?: string): ReadonlyArray<string> =>
{
    if (fromHeader !== undefined && secureUrl(fromHeader))
    {
        return [fromHeader];
    }

    const parsed = parse(serverUrl);

    if (parsed === undefined)
    {
        return [];
    }

    const path = parsed.pathname.replace(/\/+$/, "");
    const root = `${parsed.origin}/.well-known/oauth-protected-resource`;

    return path === "" ? [root] : [`${root}${path}`, root];
};

/**
 * 인가 서버 메타데이터를 찾을 주소. issuer 에 경로가 있으면 셋, 없으면 둘이다(명세 「Authorization Server Metadata Discovery」).
 */
export const authorizationServerMetadataUrls = (issuer: string): ReadonlyArray<string> =>
{
    const parsed = parse(issuer);

    if (parsed === undefined)
    {
        return [];
    }

    const path = parsed.pathname.replace(/\/+$/, "");

    return path === ""
        ? [`${parsed.origin}/.well-known/oauth-authorization-server`, `${parsed.origin}/.well-known/openid-configuration`]
        : [
            `${parsed.origin}/.well-known/oauth-authorization-server${path}`,
            `${parsed.origin}/.well-known/openid-configuration${path}`,
            `${parsed.origin}${path}/.well-known/openid-configuration`,
        ];
};

export type OAuthRead<T, E extends string> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly reason: E };

const Strings = Schema.Array(Schema.String);

const ProtectedResourceDocument = Schema.Struct({
    resource: Schema.String,
    authorization_servers: Schema.optionalKey(Strings),
    scopes_supported: Schema.optionalKey(Strings),
});

export interface ProtectedResource
{
    /** PRM 이 밝힌 자원의 주소. 인가 요청과 토큰 요청의 `resource` 로 보낸다 */
    readonly resource: string;
    readonly authorizationServers: ReadonlyArray<string>;
    readonly scopesSupported?: ReadonlyArray<string>;
}

/**
 * 보호 자원 메타데이터를 읽는다. `resource` 가 앱 서버의 주소를 덮어야 하고(RFC 9728 §3.3), 인가 서버가 하나는 있어야 한다.
 *
 * ⚠ `resource` 를 견주지 않으면 다른 자원의 메타데이터를 들고 와 그 자원의 토큰을 받게 할 수 있다.
 */
export const readProtectedResource = (body: unknown, serverUrl: string): OAuthRead<ProtectedResource, "invalid" | "resource-mismatch" | "no-authorization-server"> =>
{
    const decoded = Schema.decodeUnknownOption(ProtectedResourceDocument)(body);

    if (Option.isNone(decoded))
    {
        return { ok: false, reason: "invalid" };
    }

    const document = decoded.value;

    if (!resourceCovers(document.resource, serverUrl))
    {
        return { ok: false, reason: "resource-mismatch" };
    }

    const servers = (document.authorization_servers ?? []).filter((server) => secureUrl(server));

    if (servers.length === 0)
    {
        return { ok: false, reason: "no-authorization-server" };
    }

    return {
        ok: true,
        value: {
            resource: canonicalResource(document.resource) ?? document.resource,
            authorizationServers: servers,
            ...(document.scopes_supported === undefined ? {} : { scopesSupported: document.scopes_supported }),
        },
    };
};

const AuthorizationServerDocument = Schema.Struct({
    issuer: Schema.String,
    authorization_endpoint: Schema.String,
    token_endpoint: Schema.String,
    registration_endpoint: Schema.optionalKey(Schema.String),
    revocation_endpoint: Schema.optionalKey(Schema.String),
    scopes_supported: Schema.optionalKey(Strings),
    code_challenge_methods_supported: Schema.optionalKey(Strings),
    token_endpoint_auth_methods_supported: Schema.optionalKey(Strings),
    client_id_metadata_document_supported: Schema.optionalKey(Schema.Boolean),
    authorization_response_iss_parameter_supported: Schema.optionalKey(Schema.Boolean),
});

export interface AuthorizationServer
{
    readonly issuer: string;
    readonly authorizationEndpoint: string;
    readonly tokenEndpoint: string;
    readonly registrationEndpoint?: string;
    readonly revocationEndpoint?: string;
    readonly scopesSupported?: ReadonlyArray<string>;
    readonly tokenEndpointAuthMethods?: ReadonlyArray<string>;
    /** Client ID Metadata Document 를 받는가 */
    readonly clientIdMetadataDocument: boolean;
    /** 인가 응답에 `iss` 를 싣는가(RFC 9207). 참이면 `iss` 가 없는 응답을 버린다 */
    readonly issParameter: boolean;
}

export type AuthorizationServerFailure = "invalid" | "issuer-mismatch" | "no-pkce" | "insecure";

/**
 * 인가 서버 메타데이터를 읽는다.
 *
 * | 거절 | 이유 |
 * |---|---|
 * | `issuer-mismatch` | 문서의 `issuer` 가 주소를 지은 issuer 와 글자 그대로 다르다. 다른 인가 서버를 흉내 내는 문서다(RFC 8414 §3.3) |
 * | `no-pkce` | `code_challenge_methods_supported` 가 없거나 `S256` 이 없다. 명세는 PKCE 를 확인하지 못하면 멈추라고 한다 |
 * | `insecure` | 인가 · 토큰 · 등록 · 철회 끝점 가운데 https 도 루프백도 아닌 것이 있다 |
 */
export const readAuthorizationServer = (body: unknown, issuer: string): OAuthRead<AuthorizationServer, AuthorizationServerFailure> =>
{
    const decoded = Schema.decodeUnknownOption(AuthorizationServerDocument)(body);

    if (Option.isNone(decoded))
    {
        return { ok: false, reason: "invalid" };
    }

    const document = decoded.value;

    if (document.issuer !== issuer)
    {
        return { ok: false, reason: "issuer-mismatch" };
    }

    if (!(document.code_challenge_methods_supported ?? []).includes("S256"))
    {
        return { ok: false, reason: "no-pkce" };
    }

    const endpoints = [document.authorization_endpoint, document.token_endpoint, document.registration_endpoint, document.revocation_endpoint].filter((endpoint) => endpoint !== undefined);

    if (!endpoints.every((endpoint) => secureUrl(endpoint)))
    {
        return { ok: false, reason: "insecure" };
    }

    return {
        ok: true,
        value: {
            issuer: document.issuer,
            authorizationEndpoint: document.authorization_endpoint,
            tokenEndpoint: document.token_endpoint,
            ...(document.registration_endpoint === undefined ? {} : { registrationEndpoint: document.registration_endpoint }),
            ...(document.revocation_endpoint === undefined ? {} : { revocationEndpoint: document.revocation_endpoint }),
            ...(document.scopes_supported === undefined ? {} : { scopesSupported: document.scopes_supported }),
            ...(document.token_endpoint_auth_methods_supported === undefined ? {} : { tokenEndpointAuthMethods: document.token_endpoint_auth_methods_supported }),
            clientIdMetadataDocument: document.client_id_metadata_document_supported === true,
            issParameter: document.authorization_response_iss_parameter_supported === true,
        },
    };
};
