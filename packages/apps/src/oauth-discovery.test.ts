import { describe, expect, it } from "vitest";

import {
    authorizationServerMetadataUrls,
    canonicalResource,
    parseBearerChallenge,
    protectedResourceMetadataUrls,
    readAuthorizationServer,
    readProtectedResource,
    resourceCovers,
    secureUrl,
} from "./oauth-discovery";

/**
 * 원격 앱 서버의 OAuth 발견(MCP 인가 명세 2026-07-28). 401 의 도전 → 보호 자원 메타데이터 → 인가 서버 메타데이터의 차례다.
 */
const AS = {
    issuer: "https://auth.example.com/tenant1",
    authorization_endpoint: "https://auth.example.com/tenant1/authorize",
    token_endpoint: "https://auth.example.com/tenant1/token",
    registration_endpoint: "https://auth.example.com/tenant1/register",
    code_challenge_methods_supported: ["S256"],
    scopes_supported: ["files:read", "offline_access"],
};

describe("401 의 도전", () =>
{
    it("Bearer 도전에서 resource_metadata · scope · error 를 읽고, 따옴표 안의 쉼표와 이스케이프를 지킨다", () =>
    {
        expect(parseBearerChallenge("Bearer resource_metadata=\"https://mcp.example.com/.well-known/oauth-protected-resource\", scope=\"files:read files:write\"")).toEqual({
            resourceMetadata: "https://mcp.example.com/.well-known/oauth-protected-resource",
            scope: "files:read files:write",
        });
        expect(parseBearerChallenge("Bearer error=\"insufficient_scope\", scope=\"files:write\", error_description=\"쓰기 권한, \\\"files:write\\\" 가 필요해요\"")).toEqual({
            scope: "files:write",
            error: "insufficient_scope",
            errorDescription: "쓰기 권한, \"files:write\" 가 필요해요",
        });
    });

    it("다른 방식의 도전과 섞여 와도 Bearer 의 매개변수만 읽고, 매개변수 이름의 대소문자는 가리지 않는다", () =>
    {
        expect(parseBearerChallenge("Basic realm=\"x\", DPoP algs=\"ES256\", BEARER Scope=\"a\", Resource_Metadata=\"https://x.example/m\"")).toEqual({ scope: "a", resourceMetadata: "https://x.example/m" });
        expect(parseBearerChallenge("Bearer realm=\"mcp\", scope=\"a\", Basic realm=\"other\", scope=\"b\"")).toEqual({ scope: "a" });
        expect(parseBearerChallenge("Bearer resource_metadata=https://x.example/m, scope=a")).toEqual({ resourceMetadata: "https://x.example/m", scope: "a" });
    });

    it("Bearer 가 없거나 머리가 없으면 도전이 없다", () =>
    {
        expect(parseBearerChallenge("Basic realm=\"x\"")).toBeUndefined();
        expect(parseBearerChallenge(null)).toBeUndefined();
        expect(parseBearerChallenge("Bearer")).toEqual({});
    });
});

describe("보호 자원 메타데이터", () =>
{
    it("머리가 준 주소가 있으면 그것 하나만 읽고, 없으면 경로를 끼운 주소 → 뿌리 주소 차례로 읽는다", () =>
    {
        expect(protectedResourceMetadataUrls("https://example.com/public/mcp", "https://example.com/meta")).toEqual(["https://example.com/meta"]);
        expect(protectedResourceMetadataUrls("https://example.com/public/mcp")).toEqual([
            "https://example.com/.well-known/oauth-protected-resource/public/mcp",
            "https://example.com/.well-known/oauth-protected-resource",
        ]);
        expect(protectedResourceMetadataUrls("https://example.com/")).toEqual(["https://example.com/.well-known/oauth-protected-resource"]);
    });

    it("머리가 준 주소가 https 도 루프백도 아니면 그 주소를 버리고 정해진 주소를 읽는다", () =>
    {
        expect(protectedResourceMetadataUrls("https://example.com/mcp", "http://evil.example/meta")).toEqual([
            "https://example.com/.well-known/oauth-protected-resource/mcp",
            "https://example.com/.well-known/oauth-protected-resource",
        ]);
    });

    it("resource 가 앱 서버의 주소를 덮어야 받고, 인가 서버가 하나도 없으면 받지 않는다", () =>
    {
        expect(readProtectedResource({ resource: "https://mcp.example.com/mcp", authorization_servers: [AS.issuer], scopes_supported: ["files:read"] }, "https://MCP.example.com/mcp/")).toEqual({
            ok: true,
            value: { resource: "https://mcp.example.com/mcp", authorizationServers: [AS.issuer], scopesSupported: ["files:read"] },
        });
        expect(readProtectedResource({ resource: "https://mcp.example.com", authorization_servers: [AS.issuer] }, "https://mcp.example.com/mcp")).toMatchObject({ ok: true, value: { resource: "https://mcp.example.com" } });
        expect(readProtectedResource({ resource: "https://other.example.com/mcp", authorization_servers: [AS.issuer] }, "https://mcp.example.com/mcp")).toEqual({ ok: false, reason: "resource-mismatch" });
        expect(readProtectedResource({ resource: "https://mcp.example.com/mcp-admin", authorization_servers: [AS.issuer] }, "https://mcp.example.com/mcp")).toEqual({ ok: false, reason: "resource-mismatch" });
        expect(readProtectedResource({ resource: "https://mcp.example.com/mcp", authorization_servers: ["http://auth.example.com"] }, "https://mcp.example.com/mcp")).toEqual({ ok: false, reason: "no-authorization-server" });
        expect(readProtectedResource({ authorization_servers: [AS.issuer] }, "https://mcp.example.com/mcp")).toEqual({ ok: false, reason: "invalid" });
    });

    it("정준 주소는 스킴과 호스트를 소문자로 두고 조각과 끝의 / 를 뗀다", () =>
    {
        expect(canonicalResource("HTTPS://MCP.Example.com:8443/Server/MCP/#frag")).toBe("https://mcp.example.com:8443/Server/MCP");
        expect(canonicalResource("https://mcp.example.com/")).toBe("https://mcp.example.com");
        expect(canonicalResource("mcp.example.com")).toBeUndefined();
        expect(resourceCovers("https://mcp.example.com", "https://mcp.example.com/mcp")).toBe(true);
        expect(resourceCovers("https://mcp.example.com/mc", "https://mcp.example.com/mcp")).toBe(false);
    });
});

describe("인가 서버 메타데이터", () =>
{
    it("issuer 에 경로가 있으면 OAuth(경로 끼움) → OIDC(경로 끼움) → OIDC(경로 덧붙임), 없으면 OAuth → OIDC 차례로 읽는다", () =>
    {
        expect(authorizationServerMetadataUrls("https://auth.example.com/tenant1")).toEqual([
            "https://auth.example.com/.well-known/oauth-authorization-server/tenant1",
            "https://auth.example.com/.well-known/openid-configuration/tenant1",
            "https://auth.example.com/tenant1/.well-known/openid-configuration",
        ]);
        expect(authorizationServerMetadataUrls("https://auth.example.com")).toEqual([
            "https://auth.example.com/.well-known/oauth-authorization-server",
            "https://auth.example.com/.well-known/openid-configuration",
        ]);
    });

    it("문서의 issuer 가 주소를 지은 issuer 와 글자 그대로 같아야 받는다", () =>
    {
        expect(readAuthorizationServer(AS, AS.issuer)).toMatchObject({ ok: true, value: { issuer: AS.issuer, tokenEndpoint: AS.token_endpoint, registrationEndpoint: AS.registration_endpoint, clientIdMetadataDocument: false, issParameter: false } });
        expect(readAuthorizationServer({ ...AS, issuer: "https://honest.example" }, "https://attacker.example")).toEqual({ ok: false, reason: "issuer-mismatch" });
        expect(readAuthorizationServer(AS, `${AS.issuer}/`)).toEqual({ ok: false, reason: "issuer-mismatch" });
    });

    it("code_challenge_methods_supported 가 없거나 S256 이 없으면 PKCE 를 확인하지 못한 것이라 멈춘다", () =>
    {
        const { code_challenge_methods_supported: _, ...withoutPkce } = AS;

        expect(readAuthorizationServer(withoutPkce, AS.issuer)).toEqual({ ok: false, reason: "no-pkce" });
        expect(readAuthorizationServer({ ...AS, code_challenge_methods_supported: ["plain"] }, AS.issuer)).toEqual({ ok: false, reason: "no-pkce" });
    });

    it("끝점은 https 이거나 루프백의 http 여야 한다", () =>
    {
        expect(readAuthorizationServer({ ...AS, token_endpoint: "http://auth.example.com/token" }, AS.issuer)).toEqual({ ok: false, reason: "insecure" });
        expect(readAuthorizationServer({ ...AS, issuer: "http://127.0.0.1:3920/oauth", authorization_endpoint: "http://127.0.0.1:3920/oauth/authorize", token_endpoint: "http://localhost:3920/oauth/token", registration_endpoint: "http://[::1]:3920/oauth/register" }, "http://127.0.0.1:3920/oauth")).toMatchObject({ ok: true });
        expect(secureUrl("https://x.example/a#b")).toBe(false);
    });

    it("CIMD 를 받는지와 인가 응답에 iss 를 싣는지를 함께 읽는다", () =>
    {
        expect(readAuthorizationServer({ ...AS, client_id_metadata_document_supported: true, authorization_response_iss_parameter_supported: true }, AS.issuer)).toMatchObject({ ok: true, value: { clientIdMetadataDocument: true, issParameter: true } });
    });
});
