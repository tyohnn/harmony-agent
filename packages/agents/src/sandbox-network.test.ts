import { describe, expect, it } from "vitest";

import { hostOfUrl, PACKAGE_MANAGER_HOSTS, sandboxNetworkPolicy } from "./sandbox-network";

/**
 * 자리 샌드박스의 네트워크 정책(실행 구조 C-6). 환경의 `networking` 을 Vercel Sandbox 의 정책으로 옮긴다.
 */
describe("sandboxNetworkPolicy", () =>
{
    const required = ["os.example.com", "abc.supabase.co"];

    it("Unrestricted 환경은 모든 호스트를 연다", () =>
    {
        expect(sandboxNetworkPolicy({ networking: { type: "unrestricted" }, required })).toBe("allow-all");
    });

    it("Limited 환경은 적은 호스트와 실행기가 꼭 닿을 호스트만 연다", () =>
    {
        expect(sandboxNetworkPolicy({ networking: { type: "limited", allowed_hosts: ["api.github.com"] }, required, mcpHosts: ["mcp.notion.com"] }))
            .toEqual({ allow: ["api.github.com", "os.example.com", "abc.supabase.co"] });
    });

    it("적은 호스트가 없어도 실행기가 꼭 닿을 호스트는 연다", () =>
    {
        expect(sandboxNetworkPolicy({ networking: { type: "limited" }, required })).toEqual({ allow: required });
    });

    it("패키지 관리자를 허용하면 패키지 저장소의 호스트를 더한다", () =>
    {
        expect(sandboxNetworkPolicy({ networking: { type: "limited", allow_package_managers: true }, required })).toEqual({ allow: [...required, ...PACKAGE_MANAGER_HOSTS] });
    });

    it("패키지 저장소의 apt 호스트는 샌드박스 이미지(Ubuntu)의 것이고 Amazon Linux 의 호스트는 열지 않는다", () =>
    {
        expect(PACKAGE_MANAGER_HOSTS).toEqual(expect.arrayContaining(["archive.ubuntu.com", "security.ubuntu.com"]));
        expect(PACKAGE_MANAGER_HOSTS.filter((host) => host.includes("amazon"))).toEqual([]);
    });

    it("MCP 서버를 허용하면 턴에 실린 MCP 서버의 호스트를 더한다", () =>
    {
        expect(sandboxNetworkPolicy({ networking: { type: "limited", allow_mcp_servers: true }, required, mcpHosts: ["mcp.notion.com"] })).toEqual({ allow: [...required, "mcp.notion.com"] });
    });

    it("같은 호스트는 소문자로 맞춰 한 번만 싣는다", () =>
    {
        expect(sandboxNetworkPolicy({ networking: { type: "limited", allowed_hosts: ["OS.example.com"], allow_mcp_servers: true }, required, mcpHosts: ["os.example.com"] }))
            .toEqual({ allow: ["os.example.com", "abc.supabase.co"] });
    });
});

describe("네트워크 시크릿", () =>
{
    const required = ["os.example.com"];
    const secrets = [{ host: "API.github.com", header: "Authorization", value: "Bearer ghp_x" }, { host: "api.github.com", header: "X-Org", value: "acme" }];

    it("시크릿의 호스트는 Limited 에서도 열고, 같은 호스트의 헤더는 한 줄로 모아 프록시가 붙일 것으로 싣는다", () =>
    {
        expect(sandboxNetworkPolicy({ networking: { type: "limited" }, required, secrets })).toEqual({
            allow: [...required, "api.github.com"],
            inject: [{ host: "api.github.com", headers: { Authorization: "Bearer ghp_x", "X-Org": "acme" } }],
        });
    });

    it("제한 없음이어도 시크릿이 있으면 모든 호스트(*)와 시크릿의 호스트를 적고, 없으면 allow-all 그대로다", () =>
    {
        expect(sandboxNetworkPolicy({ networking: { type: "unrestricted" }, required, secrets: secrets.slice(0, 1) })).toEqual({ allow: ["*", "api.github.com"], inject: [{ host: "api.github.com", headers: { Authorization: "Bearer ghp_x" } }] });
        expect(sandboxNetworkPolicy({ networking: { type: "unrestricted" }, required, secrets: [] })).toBe("allow-all");
    });
});

describe("hostOfUrl", () =>
{
    it("주소의 호스트를 소문자로 꺼내고, 주소가 아니면 비운다", () =>
    {
        expect(hostOfUrl("https://OS.example.com:8443/api/x")).toBe("os.example.com");
        expect(hostOfUrl("os.example.com")).toBeUndefined();
    });
});
