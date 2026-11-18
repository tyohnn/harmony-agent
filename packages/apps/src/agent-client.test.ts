import { describe, expect, it } from "vitest";

import { acceptsAgentClients, agentRegistrationRequest, CLIENT_ASSERTION_TYPE, clientAssertionClaims, clientCredentialsBody, readAgentRegistration } from "./agent-client";

/**
 * 에이전트의 계정. 소유자의 토큰으로 등록하고, 배포된 에이전트는 우리 키로 서명한 증서로 토큰을 받는다.
 */
const NOW = new Date("2026-11-06T10:00:00.000Z");

describe("에이전트의 계정", () =>
{
    it("등록 끝점이 있고 토큰 끝점이 private_key_jwt 를 받는 인가 서버만 에이전트의 계정을 받는다", () =>
    {
        expect(acceptsAgentClients({ registrationEndpoint: "https://as.example/register", tokenEndpointAuthMethods: ["none", "private_key_jwt"] })).toBe(true);
        expect(acceptsAgentClients({ tokenEndpointAuthMethods: ["private_key_jwt"] })).toBe(false);
        expect(acceptsAgentClients({ registrationEndpoint: "https://as.example/register", tokenEndpointAuthMethods: ["none"] })).toBe(false);
        expect(acceptsAgentClients({ registrationEndpoint: "https://as.example/register" })).toBe(false);
    });

    it("등록은 이름 · client_credentials · private_key_jwt · 공개 키 주소만 싣고, 콜백 · 범위 · 비밀은 싣지 않는다", () =>
    {
        const body = agentRegistrationRequest({ clientName: "메디웨이 자문 코디네이터", jwksUri: "https://os.example/oauth/jwks.json" });

        expect(body).toEqual({
            client_name: "메디웨이 자문 코디네이터",
            grant_types: ["client_credentials"],
            token_endpoint_auth_method: "private_key_jwt",
            token_endpoint_auth_signing_alg: "ES256",
            jwks_uri: "https://os.example/oauth/jwks.json",
        });
        expect(Object.keys(body)).not.toContain("redirect_uris");
        expect(Object.keys(body)).not.toContain("scope");
    });

    it("등록의 답에서 클라이언트 번호와 관리 토큰 · 관리 주소를 읽고, 실려 온 비밀은 버린다", () =>
    {
        expect(readAgentRegistration({ client_id: "agent-1", client_secret: "s3cr3t", registration_access_token: "rat", registration_client_uri: "https://as.example/register/agent-1" })).toEqual({
            ok: true,
            value: { clientId: "agent-1", registrationAccessToken: "rat", registrationClientUri: "https://as.example/register/agent-1" },
        });
        expect(readAgentRegistration({ client_id: "agent-1" })).toEqual({ ok: true, value: { clientId: "agent-1" } });
    });

    it("관리 주소가 https 도 루프백도 아니면 관리 토큰과 함께 버리고, 클라이언트를 밝히는 법을 바꿔 적은 답과 번호 없는 답은 받지 않는다", () =>
    {
        expect(readAgentRegistration({ client_id: "agent-1", registration_access_token: "rat", registration_client_uri: "http://as.example/register/agent-1" })).toEqual({ ok: true, value: { clientId: "agent-1" } });
        expect(readAgentRegistration({ client_id: "agent-1", token_endpoint_auth_method: "client_secret_basic" })).toEqual({ ok: false, reason: "auth-method" });
        expect(readAgentRegistration({ client_id: "" })).toEqual({ ok: false, reason: "invalid" });
        expect(readAgentRegistration("nope")).toEqual({ ok: false, reason: "invalid" });
    });

    it("증서는 발급자와 주체가 클라이언트 번호이고 받는 이는 인가 서버의 issuer 이며 5분 안에 끝난다", () =>
    {
        expect(clientAssertionClaims({ clientId: "agent-1", issuer: "https://as.example", now: NOW, jti: "j-1" })).toEqual({
            iss: "agent-1",
            sub: "agent-1",
            aud: "https://as.example",
            iat: NOW.getTime() / 1000,
            exp: NOW.getTime() / 1000 + 300,
            jti: "j-1",
        });
    });

    it("토큰 요청은 client_credentials 에 서명한 증서와 자원을 싣고, 클라이언트 번호와 비밀은 따로 싣지 않는다", () =>
    {
        const body = clientCredentialsBody({ assertion: "a.b.c", resource: "https://app.example/mcp" });

        expect(body).toEqual({ grant_type: "client_credentials", client_assertion_type: CLIENT_ASSERTION_TYPE, client_assertion: "a.b.c", resource: "https://app.example/mcp" });
        expect(clientCredentialsBody({ assertion: "a.b.c", resource: "https://app.example/mcp", scope: "cards.read" })).toMatchObject({ scope: "cards.read" });
    });
});
