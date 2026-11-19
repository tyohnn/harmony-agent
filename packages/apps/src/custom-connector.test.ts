import { describe, expect, it } from "vitest";

import { customConnectorId, customConnectorManifest, hostLabel, readCustomConnector } from "./custom-connector";

/**
 * 커스텀 커넥터: 사람이 원격 MCP 서버의 주소 하나로 더하는 앱(2026-11-18).
 */
describe("커스텀 커넥터", () =>
{
    it("원격 MCP 서버의 주소 하나를 받고 https(루프백은 http)만 받는다", () =>
    {
        expect(readCustomConnector({ url: "https://mcp.linear.app/mcp", name: "리니어" })).toEqual({ ok: true, input: { url: "https://mcp.linear.app/mcp", name: "리니어" } });
        expect(readCustomConnector({ url: "http://127.0.0.1:3820/mcp", name: "할 일" }).ok).toBe(true);
        expect(readCustomConnector({ url: "http://example.com/mcp" }).ok).toBe(false);
        expect(readCustomConnector({ url: "https://user:pw@example.com/mcp" }).ok).toBe(false);
        expect(readCustomConnector({ name: "주소 없음" }).ok).toBe(false);
        expect(readCustomConnector(null).ok).toBe(false);
    });

    it("이름을 비우면 주소의 호스트에서 짓고, 줄바꿈 · 꺾쇠나 40자를 넘는 이름은 거절한다", () =>
    {
        expect(readCustomConnector({ url: "https://mcp.linear.app/mcp", name: "  " })).toEqual({ ok: true, input: { url: "https://mcp.linear.app/mcp", name: "linear" } });
        expect(readCustomConnector({ url: "https://mcp.linear.app/mcp", name: "a\nb" }).ok).toBe(false);
        expect(readCustomConnector({ url: "https://mcp.linear.app/mcp", name: "<b>" }).ok).toBe(false);
        expect(readCustomConnector({ url: "https://mcp.linear.app/mcp", name: "가".repeat(41) }).ok).toBe(false);
        expect(hostLabel("https://www.api.example.co/mcp")).toBe("example");
    });

    it("앱 번호는 호스트에서 짓고, 이미 쓰는 번호이거나 앱 번호의 규칙에 맞지 않으면 꼬리를 붙인다", () =>
    {
        expect(customConnectorId("https://mcp.linear.app/mcp", new Set())).toBe("linear");
        expect(customConnectorId("https://mcp.linear.app/mcp", new Set(["linear"]), () => "ab12")).toBe("linear-ab12");
        expect(customConnectorId("http://127.0.0.1:3820/mcp", new Set(), () => "ab12")).toBe("custom");
        expect(customConnectorId("https://mine.example.com/mcp", new Set(), () => "ab12")).toBe("mine-ab12");
        expect(customConnectorId("https://my_tools.example.com/mcp", new Set())).toBe("my-tools");
    });

    it("매니페스트는 서버 주소와 이름뿐이고 권한은 청하지 않는다", () =>
    {
        expect(customConnectorManifest("linear", { url: "https://mcp.linear.app/mcp", name: "리니어" })).toEqual({ id: "linear", name: "리니어", server: { url: "https://mcp.linear.app/mcp" }, permissions: [] });
    });
});
