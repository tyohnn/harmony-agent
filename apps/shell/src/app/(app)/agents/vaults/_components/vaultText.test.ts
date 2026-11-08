import { describe, expect, it } from "vitest";

import { authLabel, credentialDisplayId, issueAt, subtitleOf, vaultDisplayId } from "./vaultText";

describe("금고 화면의 글", () =>
{
    it("번호는 하이픈을 걷고 앞 24자만 보인다", () =>
    {
        expect(vaultDisplayId("0a1b2c3d-4e5f-6071-8293-a4b5c6d7e8f9")).toBe("vlt_0a1b2c3d4e5f60718293a4b5");
        expect(credentialDisplayId("0a1b2c3d-4e5f-6071-8293-a4b5c6d7e8f9")).toBe("vcrd_0a1b2c3d4e5f60718293a4b5");
    });

    it("인증 칸은 종류를 적고 MCP OAuth 는 연결 상태를 덧붙인다", () =>
    {
        expect(authLabel({ type: "bearer" })).toBe("Bearer 토큰");
        expect(authLabel({ type: "env_var" })).toBe("환경 변수");
        expect(authLabel({ type: "mcp_oauth", connection: "not_connected" })).toBe("MCP OAuth · 연결 전");
        expect(authLabel({ type: "mcp_oauth", connection: "connected" })).toBe("MCP OAuth · 연결됨");
    });

    it("보조 글은 서버 주소, 없으면 변수 이름이다", () =>
    {
        expect(subtitleOf({ serverUrl: "https://x.com" })).toBe("https://x.com");
        expect(subtitleOf({ envName: "MY_KEY" })).toBe("MY_KEY");
        expect(subtitleOf({})).toBeUndefined();
    });

    it("허용 호스트의 문제는 호스트 칸 어느 줄이든 그 칸 아래에 선다", () =>
    {
        const issues = [{ kind: "host_invalid", at: "networking.allowedHosts.1" }] as const;

        expect(issueAt(issues, "networking.allowedHosts")).toBe("호스트 모양이 아니에요. 예: api.example.com");
        expect(issueAt(issues, "value")).toBeUndefined();
    });
});
