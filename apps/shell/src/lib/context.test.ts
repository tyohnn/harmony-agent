import { describe, expect, it } from "vitest";

import type { ContextUsage } from "@os-playground/session";

import { contextBreakdown, contextTone, legendPercent, legendTokens, updatedAgo } from "./context";

const usage: ContextUsage = {
    totalTokens: 261_900,
    maxTokens: 1_000_000,
    percentage: 26.19,
    categories: [
        { id: "system_prompt", name: "System prompt", tokens: 3_100, color: "promptBorder", kind: "used" },
        { id: "system_tools", name: "System tools", tokens: 18_000, color: "inactive", kind: "used" },
        { id: "mcp_tools", name: "MCP tools", tokens: 0, color: "cyan_FOR_SUBAGENTS_ONLY", kind: "used" },
        { id: "messages", name: "Messages", tokens: 188_000, color: "purple_FOR_SUBAGENTS_ONLY", kind: "used" },
        { id: "free_space", name: "Free space", tokens: 705_100, color: "promptBorder", kind: "free" },
        { id: "autocompact_buffer", name: "Autocompact buffer", tokens: 33_000, color: "inactive", kind: "buffer" },
        { id: "mcp_tools_deferred", name: "MCP tools (deferred)", tokens: 950, color: "inactive", kind: "deferred" },
    ],
    mcpTools: [],
    memoryFiles: [],
    agents: [],
};

describe("세션 레일의 컨텍스트", () =>
{
    it("헤더 줄은 반올림한 몫과 쓴 토큰 / 창의 크기다", () =>
    {
        const breakdown = contextBreakdown(usage);

        expect(breakdown.used).toBe("26% 사용됨");
        expect(breakdown.amount).toBe("261.9k / 1M");
    });

    it("0 토큰인 항목은 막대에도 범례에도 서지 않는다", () =>
    {
        const breakdown = contextBreakdown(usage);

        expect(breakdown.legend.map((row) => row.name)).not.toContain("MCP tools");
        expect(breakdown.start.map((segment) => segment.key)).not.toContain("mcp_tools");
    });

    it("범례는 쓴 것 · 압축 예비 · 남은 공간 턴이고, 남은 공간이 맨 끝이다", () =>
    {
        expect(contextBreakdown(usage).legend.map((row) => row.name)).toEqual(["System prompt", "System tools", "Messages", "Autocompact buffer", "Free space"]);
    });

    it("범례의 토큰은 소수 한 자리의 k 이고 몫은 창에 대한 소수 한 자리 백분율이다", () =>
    {
        const messages = contextBreakdown(usage).legend.find((row) => row.key === "messages");

        expect(messages).toEqual({ key: "messages", name: "Messages", tokens: "188.0k", percent: "18.8%", tone: "messages" });
        expect(legendTokens(950)).toBe("950");
        expect(legendTokens(18_000)).toBe("18.0k");
        expect(legendPercent(18_800, 100_000)).toBe("18.8%");
    });

    it("창 밖의 항목은 막대에 서지 않고 범례의 맨 아래에 몫 없이 선다", () =>
    {
        const breakdown = contextBreakdown(usage);

        expect(breakdown.deferred).toEqual([{ key: "mcp_tools_deferred", name: "MCP tools (deferred)", tokens: "950", percent: "—", tone: "neutral" }]);
        expect([...breakdown.start, ...breakdown.end].map((segment) => segment.key)).not.toContain("mcp_tools_deferred");
    });

    it("막대는 쓴 것을 왼쪽에, 압축 예비를 오른쪽 끝에 두고 너비는 창에 대한 몫이다", () =>
    {
        const breakdown = contextBreakdown(usage);

        expect(breakdown.start.map((segment) => [segment.key, Number(segment.width.toFixed(2))])).toEqual([["system_prompt", 0.31], ["system_tools", 1.8], ["messages", 18.8]]);
        expect(breakdown.end.map((segment) => segment.key)).toEqual(["autocompact_buffer"]);
    });

    it("색은 SDK 의 색 문자열이 아니라 항목의 id 로 선택하고, 모르는 id 는 회색이다", () =>
    {
        expect(contextTone("messages")).toBe("messages");
        expect(contextTone("mcp_tools")).toBe("mcp");
        expect(contextTone("system_tools")).toBe("system");
        expect(contextTone("memory_files")).toBe("memory");
        expect(contextTone("free_space")).toBe("free");
        expect(contextTone("skills")).toBe("neutral");
        expect(contextTone(undefined)).toBe("neutral");
    });

    it("마지막으로 측정한 뒤 지난 시간은 1분 안이면 「방금」, 그 뒤로 분 · 시간 · 일 전이다", () =>
    {
        expect(updatedAgo(20_000)).toBe("방금");
        expect(updatedAgo(3 * 60_000)).toBe("3분 전");
        expect(updatedAgo(2 * 3_600_000 + 5)).toBe("2시간 전");
        expect(updatedAgo(4 * 86_400_000)).toBe("4일 전");
    });
});
