import { describe, expect, it } from "vitest";

import type { AuthorizationServer } from "./oauth-discovery";
import {
    authorizationUrl,
    chooseRegistration,
    clientMetadataDocument,
    codeExchangeBody,
    coversScope,
    freshness,
    readCallback,
    readRegistration,
    readTokens,
    refreshBody,
    registrationRequest,
    requestedScope,
    scopeShortfall,
    scopeUnion,
    tokenErrorOf,
    validClientMetadataUrl,
} from "./oauth-flow";

/**
 * 원격 앱 서버의 OAuth 2.1 흐름. 우리 셸은 공개 클라이언트이고, PKCE(S256)와 `resource` 를 항상 담는다.
 */
const server: AuthorizationServer = {
    issuer: "https://auth.example.com",
    authorizationEndpoint: "https://auth.example.com/authorize",
    tokenEndpoint: "https://auth.example.com/token",
    registrationEndpoint: "https://auth.example.com/register",
    scopesSupported: ["cards.read", "cards.write", "offline_access"],
    clientIdMetadataDocument: true,
    issParameter: true,
};

const NOW = new Date("2026-11-05T09:00:00.000Z");

describe("클라이언트 등록", () =>
{
    it("미리 받은 번호 → CIMD → 동적 등록 차례로 선택하고, 어느 것도 없으면 사람이 번호를 넣어야 한다", () =>
    {
        const cimd = "https://os.example.com/oauth/client-metadata.json";

        expect(chooseRegistration(server, { preRegisteredClientId: "given", clientMetadataUrl: cimd })).toEqual({ kind: "pre-registered", clientId: "given" });
        expect(chooseRegistration(server, { clientMetadataUrl: cimd })).toEqual({ kind: "cimd", clientId: cimd });
        expect(chooseRegistration({ ...server, clientIdMetadataDocument: false }, { clientMetadataUrl: cimd })).toEqual({ kind: "dcr", endpoint: "https://auth.example.com/register" });
        expect(chooseRegistration({ ...server, clientIdMetadataDocument: false, registrationEndpoint: undefined }, {})).toEqual({ kind: "none" });
    });

    it("CIMD 의 client_id 는 경로가 있는 https 주소라서, 셸이 http 로 실행되면 동적 등록으로 떨어진다", () =>
    {
        expect(validClientMetadataUrl("https://os.example.com/oauth/client-metadata.json")).toBe(true);
        expect(validClientMetadataUrl("https://os.example.com/")).toBe(false);
        expect(chooseRegistration(server, { clientMetadataUrl: "http://127.0.0.1:3800/oauth/client-metadata.json" })).toEqual({ kind: "dcr", endpoint: "https://auth.example.com/register" });
    });

    it("CIMD 문서와 동적 등록의 본문은 공개 클라이언트로 인가 코드와 갱신만 청하고, 동적 등록은 콜백에 맞는 application_type 을 적는다", () =>
    {
        expect(clientMetadataDocument({ clientId: "https://os.example.com/c.json", clientName: "OS Playground", clientUri: "https://os.example.com", redirectUris: ["https://os.example.com/api/apps/a/oauth/callback"] })).toEqual({
            client_id: "https://os.example.com/c.json",
            client_name: "OS Playground",
            client_uri: "https://os.example.com",
            redirect_uris: ["https://os.example.com/api/apps/a/oauth/callback"],
            grant_types: ["authorization_code", "refresh_token"],
            response_types: ["code"],
            token_endpoint_auth_method: "none",
        });
        expect(registrationRequest({ clientName: "OS Playground", clientUri: "http://127.0.0.1:3800", redirectUri: "http://127.0.0.1:3800/api/apps/a/oauth/callback" })).toMatchObject({ application_type: "native", token_endpoint_auth_method: "none" });
        expect(registrationRequest({ clientName: "OS Playground", clientUri: "https://os.example.com", redirectUri: "https://os.example.com/api/apps/a/oauth/callback", scope: "cards.read" })).toMatchObject({ application_type: "web", scope: "cards.read" });
    });

    it("등록의 답에 비밀이 있으면 그 방식으로 토큰 끝점에 밝히고, 없으면 공개 클라이언트다", () =>
    {
        expect(readRegistration({ client_id: "c1" })).toEqual({ ok: true, value: { clientId: "c1", auth: "none" } });
        expect(readRegistration({ client_id: "c1", client_secret: "s", token_endpoint_auth_method: "client_secret_post" })).toEqual({ ok: true, value: { clientId: "c1", clientSecret: "s", auth: "client_secret_post" } });
        expect(readRegistration({ client_id: "c1", client_secret: "s" })).toEqual({ ok: true, value: { clientId: "c1", clientSecret: "s", auth: "client_secret_basic" } });
        expect(readRegistration({ client_id: "" })).toEqual({ ok: false, reason: "invalid" });
    });
});

describe("범위", () =>
{
    it("처음에는 401 도전의 scope 를, 없으면 PRM 의 scopes_supported 를, 그것도 없으면 범위를 담지 않고, 인가 서버가 받으면 offline_access 를 더한다", () =>
    {
        expect(requestedScope({ challenge: "cards.read", scopesSupported: ["cards.read", "cards.write"], serverScopes: server.scopesSupported })).toBe("cards.read offline_access");
        expect(requestedScope({ scopesSupported: ["cards.read", "cards.write"] })).toBe("cards.read cards.write");
        expect(requestedScope({ serverScopes: server.scopesSupported })).toBeUndefined();
    });

    it("단계를 올릴 때는 지난번 범위와 도전의 범위를 합쳐 청해 받았던 권한을 잃지 않는다", () =>
    {
        expect(requestedScope({ challenge: "cards.write", previous: "cards.read offline_access" })).toBe("cards.read offline_access cards.write");
        expect(scopeUnion("a b", undefined, "b c")).toBe("a b c");
        expect(scopeUnion(undefined, "")).toBeUndefined();
        expect(coversScope("a b c", "c a")).toBe(true);
        expect(coversScope("a", "a b")).toBe(false);
        expect(coversScope(undefined, undefined)).toBe(true);
    });

    it("모자란 범위는 필요한 범위 가운데 받은 범위에 없는 것이고, 모두 담았으면 없다", () =>
    {
        expect(scopeShortfall("cards.read offline_access", "cards.read cards.write")).toBe("cards.write");
        expect(scopeShortfall(undefined, "cards.write cards.write")).toBe("cards.write");
        expect(scopeShortfall("cards.read cards.write", "cards.write")).toBeUndefined();
        expect(scopeShortfall("cards.read", undefined)).toBeUndefined();
    });
});

describe("인가 요청과 콜백", () =>
{
    it("인가 요청은 PKCE S256 · state · resource 를 담는다", () =>
    {
        const url = new URL(authorizationUrl(server, { clientId: "c1", redirectUri: "http://127.0.0.1:3800/cb", codeChallenge: "ch", state: "st", resource: "https://mcp.example.com/mcp", scope: "cards.read" }));

        expect(Object.fromEntries(url.searchParams)).toEqual({
            response_type: "code",
            client_id: "c1",
            redirect_uri: "http://127.0.0.1:3800/cb",
            code_challenge: "ch",
            code_challenge_method: "S256",
            state: "st",
            resource: "https://mcp.example.com/mcp",
            scope: "cards.read",
        });
    });

    it("콜백은 state 가 다르면 버리고, 인가 서버가 iss 를 담는다고 했는데 없거나 다르면 버린다", () =>
    {
        const expected = { state: "st", issuer: "https://auth.example.com", issParameter: true };

        expect(readCallback({ code: "c", state: "st", iss: "https://auth.example.com" }, expected)).toEqual({ ok: true, value: "c" });
        expect(readCallback({ code: "c", state: "other", iss: "https://auth.example.com" }, expected)).toEqual({ ok: false, reason: "state" });
        expect(readCallback({ code: "c", iss: "https://auth.example.com" }, expected)).toEqual({ ok: false, reason: "state" });
        expect(readCallback({ code: "c", state: "st" }, expected)).toEqual({ ok: false, reason: "issuer" });
        expect(readCallback({ code: "c", state: "st", iss: "https://auth.example.com/" }, expected)).toEqual({ ok: false, reason: "issuer" });
        expect(readCallback({ code: "c", state: "st", iss: "https://AUTH.example.com" }, expected)).toEqual({ ok: false, reason: "issuer" });
    });

    it("인가 서버가 iss 를 담는다고 하지 않았으면 없어도 받고, 있으면 그래도 비교한다", () =>
    {
        const expected = { state: "st", issuer: "https://auth.example.com", issParameter: false };

        expect(readCallback({ code: "c", state: "st" }, expected)).toEqual({ ok: true, value: "c" });
        expect(readCallback({ code: "c", state: "st", iss: "https://attacker.example" }, expected)).toEqual({ ok: false, reason: "issuer" });
    });

    it("iss 를 확인한 뒤에만 error 를 거절로 읽고, iss 가 어긋난 응답의 error 는 읽지 않는다", () =>
    {
        const expected = { state: "st", issuer: "https://auth.example.com", issParameter: true };

        expect(readCallback({ error: "access_denied", state: "st", iss: "https://auth.example.com" }, expected)).toEqual({ ok: false, reason: "denied" });
        expect(readCallback({ error: "access_denied", state: "st", iss: "https://attacker.example" }, expected)).toEqual({ ok: false, reason: "issuer" });
        expect(readCallback({ state: "st", iss: "https://auth.example.com" }, expected)).toEqual({ ok: false, reason: "invalid" });
    });

    it("코드 교환과 갱신의 요청은 resource 를 담고, 갱신은 범위를 담지 않는다", () =>
    {
        expect(codeExchangeBody({ code: "c", codeVerifier: "v", redirectUri: "r", clientId: "c1", resource: "https://mcp.example.com/mcp" })).toEqual({ grant_type: "authorization_code", code: "c", code_verifier: "v", redirect_uri: "r", client_id: "c1", resource: "https://mcp.example.com/mcp" });
        expect(refreshBody({ refreshToken: "rt", clientId: "c1", resource: "https://mcp.example.com/mcp" })).toEqual({ grant_type: "refresh_token", refresh_token: "rt", client_id: "c1", resource: "https://mcp.example.com/mcp" });
    });
});

describe("토큰과 갱신 규칙", () =>
{
    it("토큰의 답에서 끝나는 때를 셈하고, Bearer 가 아니면 받지 않는다", () =>
    {
        expect(readTokens({ access_token: "at", token_type: "Bearer", expires_in: 3600, refresh_token: "rt", scope: "cards.read" }, NOW)).toEqual({
            ok: true,
            value: { accessToken: "at", refreshToken: "rt", expiresAt: "2026-11-05T10:00:00.000Z", scope: "cards.read" },
        });
        expect(readTokens({ access_token: "at", token_type: "DPoP" }, NOW)).toEqual({ ok: false, reason: "token-type" });
        expect(readTokens({ token_type: "bearer" }, NOW)).toEqual({ ok: false, reason: "invalid" });
    });

    it("갱신의 답에 새 갱신 토큰이 없으면 쓰던 것을 두고, 범위가 없으면 지난 범위를 받은 것으로 본다", () =>
    {
        expect(readTokens({ access_token: "at2", token_type: "bearer", expires_in: 60 }, NOW, { refreshToken: "rt1", scope: "cards.read" })).toEqual({
            ok: true,
            value: { accessToken: "at2", refreshToken: "rt1", expiresAt: "2026-11-05T09:01:00.000Z", scope: "cards.read" },
        });
        expect(readTokens({ access_token: "at2", token_type: "bearer", refresh_token: "rt2" }, NOW, { refreshToken: "rt1" })).toEqual({ ok: true, value: { accessToken: "at2", refreshToken: "rt2" } });
    });

    it("끝나기 전 여유 안으로 들어오면 갱신하고, 갱신 토큰이 없으면 끝날 때까지 쓰다가 끝나면 다시 연결해야 한다", () =>
    {
        const minute = 60_000;

        expect(freshness({ expiresAt: "2026-11-05T09:10:00.000Z", refreshToken: "rt" }, NOW, minute)).toBe("fresh");
        expect(freshness({ expiresAt: "2026-11-05T09:00:30.000Z", refreshToken: "rt" }, NOW, minute)).toBe("refresh");
        expect(freshness({ expiresAt: "2026-11-05T08:00:00.000Z", refreshToken: "rt" }, NOW, minute)).toBe("refresh");
        expect(freshness({ expiresAt: "2026-11-05T09:00:30.000Z" }, NOW, minute)).toBe("fresh");
        expect(freshness({ expiresAt: "2026-11-05T08:59:59.000Z" }, NOW, minute)).toBe("expired");
        expect(freshness({}, NOW, minute)).toBe("fresh");
    });

    it("invalid_grant 는 다시 연결해야 하는 거절이고, 5xx · 429 · 연결할 수 없음은 잠시의 일이다", () =>
    {
        expect(tokenErrorOf(400, { error: "invalid_grant" })).toBe("invalid-grant");
        expect(tokenErrorOf(401, { error: "invalid_client" })).toBe("invalid-client");
        expect(tokenErrorOf(400, { error: "invalid_request" })).toBe("rejected");
        expect(tokenErrorOf(503, null)).toBe("temporary");
        expect(tokenErrorOf(429, null)).toBe("temporary");
        expect(tokenErrorOf(0, null)).toBe("temporary");
    });
});
