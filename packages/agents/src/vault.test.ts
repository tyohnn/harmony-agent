import { describe, expect, it } from "vitest";

import { cleanHosts, credentialName, credentialView, decodeCredentialDraft, parseHosts, validServerUrl, vaultNameIssue, type StoredVaultCredential } from "./vault";

/** 자격 증명 금고의 순수 규칙(2026-11-08) */
describe("금고 이름", () =>
{
    it("앞뒤 빈칸을 걷고 비었거나 255자를 넘으면 거절한다", () =>
    {
        expect(vaultNameIssue("   ")).toBe("empty");
        expect(vaultNameIssue(" 운영 ")).toBeUndefined();
        expect(vaultNameIssue("가".repeat(255))).toBeUndefined();
        expect(vaultNameIssue("가".repeat(256))).toBe("too_long");
    });
});

describe("서버 주소", () =>
{
    it("http(s) 주소만 받고 주소에 든 사용자 정보는 받지 않는다", () =>
    {
        expect(validServerUrl("https://mcp.example.com/mcp")).toBe(true);
        expect(validServerUrl("http://localhost:3000")).toBe(true);
        expect(validServerUrl("ftp://example.com")).toBe(false);
        expect(validServerUrl("https://u:p@example.com")).toBe(false);
        expect(validServerUrl("mcp.example.com")).toBe(false);
    });
});

describe("허용 호스트 입력", () =>
{
    it("쉼표와 줄바꿈으로 나누고 소문자로 바꾸며 겹침을 걷는다", () =>
    {
        expect(parseHosts("API.example.com, *.example.org\nAPI.example.com")).toEqual(["api.example.com", "*.example.org", "api.example.com"]);
        expect(cleanHosts(parseHosts("a.example.com, A.example.com"))).toEqual(["a.example.com"]);
    });
});

describe("이름과 초안", () =>
{
    it("이름을 비우면 서버 주소의 호스트나 변수 이름이 이름이 된다", () =>
    {
        expect(credentialName({ type: "mcp_oauth", serverUrl: "https://mcp.notion.com/mcp" })).toBe("mcp.notion.com");
        expect(credentialName({ type: "bearer", name: " 노션 ", serverUrl: "https://x.com", token: "t" })).toBe("노션");
    });

    it("모양이 다른 본문은 초안으로 읽지 않는다", () =>
    {
        expect(decodeCredentialDraft({ type: "bearer", serverUrl: "https://x.com" })).toBeUndefined();
        expect(decodeCredentialDraft({ type: "other" })).toBeUndefined();
        expect(decodeCredentialDraft({ type: "mcp_oauth", serverUrl: "https://x.com" })).toEqual({ type: "mcp_oauth", serverUrl: "https://x.com" });
    });
});

describe("밖으로 나가는 모양", () =>
{
    it("봉인한 글을 걷고 값이 있는지만 남긴다", () =>
    {
        const stored: StoredVaultCredential = { id: "c", tenantId: "t", vaultId: "v", name: "n", type: "bearer", serverUrl: "https://x.com", sealed: "v1.aaaaaaaa.i.b", createdAt: "x", updatedAt: "x" };

        expect(credentialView(stored)).toEqual({ id: "c", tenantId: "t", vaultId: "v", name: "n", type: "bearer", serverUrl: "https://x.com", hasValue: true, createdAt: "x", updatedAt: "x" });
        expect("sealed" in credentialView(stored)).toBe(false);
    });
});
