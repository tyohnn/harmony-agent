import {
    authorizationServerMetadataUrls,
    parseBearerChallenge,
    protectedResourceMetadataUrls,
    readAuthorizationServer,
    readProtectedResource,
    type AuthorizationServer,
    type AuthorizationServerFailure,
    type BearerChallenge,
} from "@os-playground/apps";

import { call, getJson } from "./http";

/**
 * 원격 앱 서버의 OAuth 발견(7b-2). 토큰 없이 한 번 호출해 401 의 도전을 읽고, 보호 자원 메타데이터와 인가 서버 메타데이터를 차례로 읽는다.
 * 무엇을 받고 버리는지는 도메인(`@os-playground/apps` 의 `oauth-discovery.ts`)이 정한다.
 *
 * ⚠ 두드리는 요청은 2026-07-28 의 `server/discover` 다. 옛 서버도 인증이 먼저라 같은 401 을 준다. 401 이 아니면 지켜지지 않는 서버다.
 */
export interface Discovery
{
    readonly resource: string;
    readonly authorizationServer: AuthorizationServer;
    readonly scopesSupported?: ReadonlyArray<string>;
    /** 401 도전이 청한 범위. 처음 청할 범위의 정본이다 */
    readonly challengeScope?: string;
}

export type DiscoveryFailure = "unprotected" | "unreachable" | "no-resource-metadata" | "resource-mismatch" | "no-authorization-server" | AuthorizationServerFailure | "no-metadata";

export type DiscoveryResult = { readonly ok: true; readonly value: Discovery } | { readonly ok: false; readonly reason: DiscoveryFailure };

const PROBE = { jsonrpc: "2.0", id: "os-playground-auth-probe", method: "server/discover", params: { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} } } };

/** 앱 서버를 토큰 없이 두드린다. 401 이면 그 도전을, 아니면 지켜지지 않는다는 답을 돌려준다 */
export const probe = async (serverUrl: string): Promise<{ readonly status: number; readonly challenge?: BearerChallenge }> =>
{
    const answer = await call(serverUrl, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2026-07-28", "mcp-method": "server/discover" },
        body: JSON.stringify(PROBE),
    });
    const challenge = parseBearerChallenge(answer.headers.get("www-authenticate"));

    return { status: answer.status, ...(challenge === undefined ? {} : { challenge }) };
};

/** 차례대로 호출하다 처음 200 으로 온 문서를 선택한다 */
const firstDocument = async (urls: ReadonlyArray<string>): Promise<{ readonly url: string; readonly body: unknown } | undefined> =>
{
    for (const url of urls)
    {
        const answer = await getJson(url);

        if (answer.status === 200 && answer.body !== undefined)
        {
            return { url, body: answer.body };
        }
    }

    return undefined;
};

/**
 * 인가 서버 메타데이터를 issuer 의 주소들에서 차례로 읽는다. 문서가 issuer · PKCE · https 검사를 지나지 못하면 다음 주소를 보지 않고
 * 그 이유로 멈춘다(흉내 낸 문서를 건너뛰어 다른 문서를 선택하지 않는다).
 */
export const readServerMetadata = async (issuer: string): Promise<{ readonly ok: true; readonly value: AuthorizationServer } | { readonly ok: false; readonly reason: AuthorizationServerFailure | "no-metadata" }> =>
{
    const found = await firstDocument(authorizationServerMetadataUrls(issuer));

    return found === undefined ? { ok: false, reason: "no-metadata" } : readAuthorizationServer(found.body, issuer);
};

/**
 * 발견 한 번. `challenge` 를 주면 두드리지 않고 그 도전으로 시작한다(앱 서버를 호출하다 401 을 받은 자리에서).
 *
 * ⚠ PRM 의 `authorization_servers` 가 여럿이면 첫 인가 서버를 쓴다(RFC 9728 §7.6 은 선택하는 일을 클라이언트에 맡긴다).
 */
export const discover = async (serverUrl: string, given?: BearerChallenge): Promise<DiscoveryResult> =>
{
    let challenge = given;

    if (challenge === undefined)
    {
        const probed = await probe(serverUrl);

        if (probed.status === 0)
        {
            return { ok: false, reason: "unreachable" };
        }

        if (probed.status !== 401)
        {
            return { ok: false, reason: "unprotected" };
        }

        challenge = probed.challenge ?? {};
    }

    const metadata = await firstDocument(protectedResourceMetadataUrls(serverUrl, challenge.resourceMetadata));

    if (metadata === undefined)
    {
        return { ok: false, reason: "no-resource-metadata" };
    }

    const resource = readProtectedResource(metadata.body, serverUrl);

    if (!resource.ok)
    {
        return { ok: false, reason: resource.reason === "invalid" ? "no-resource-metadata" : resource.reason };
    }

    const [issuer] = resource.value.authorizationServers;

    if (issuer === undefined)
    {
        return { ok: false, reason: "no-authorization-server" };
    }

    const server = await readServerMetadata(issuer);

    if (!server.ok)
    {
        return server;
    }

    return {
        ok: true,
        value: {
            resource: resource.value.resource,
            authorizationServer: server.value,
            ...(resource.value.scopesSupported === undefined ? {} : { scopesSupported: resource.value.scopesSupported }),
            ...(challenge.scope === undefined ? {} : { challengeScope: challenge.scope }),
        },
    };
};
