import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import type { SDKControlGetContextUsageResponse } from "@anthropic-ai/claude-agent-sdk";
import { decodeRecording, encodeLine } from "@os-playground/session";

import { contextUsageEvent, measureContext } from "./context-usage";

/**
 * 2026-11-05 에 실물로 받은 `getContextUsage()` 의 응답이다. 본보기 저장소에서 claude-haiku-5-5 에게 「한 줄로 인사해 줘」라고
 * 말하고 Stop 훅에서 물었다. 모양은 SDK 가 정했으므로 그 타입으로 읽는다.
 */
const response: SDKControlGetContextUsageResponse = JSON.parse(readFileSync(join(import.meta.dirname, "context-usage.fixture.json"), "utf8"));

describe("문맥의 항목별 크기", () =>
{
    it("실물 응답의 항목을 번호 · 이름 · 크기 · 색 · 종류 그대로 옮기고, 색은 클로드 코드 테마의 키로 온다", () =>
    {
        const event = contextUsageEvent(response);

        expect(event.kind).toBe("context.usage");
        expect(event.totalTokens).toBe(14565);
        expect(event.percentage).toBe(1);
        expect(event.categories).toEqual([
            { id: "system_prompt", name: "System prompt", tokens: 142, color: "promptBorder", kind: "used" },
            { id: "system_tools", name: "System tools", tokens: 8815, color: "inactive", kind: "used" },
            { id: "system_tools_deferred", name: "System tools (deferred)", tokens: 12685, color: "inactive", kind: "deferred" },
            { id: "skills", name: "Skills", tokens: 2032, color: "warning", kind: "used" },
            { id: "messages", name: "Messages", tokens: 3576, color: "purple_FOR_SUBAGENTS_ONLY", kind: "used" },
            { id: "autocompact_buffer", name: "Autocompact buffer", tokens: 33000, color: "inactive", kind: "buffer" },
            { id: "free_space", name: "Free space", tokens: 952435, color: "promptBorder", kind: "free" },
        ]);
    });

    it("전체 크기는 컨텍스트 윈도우를 차지하는 항목(used)의 합이다", () =>
    {
        const event = contextUsageEvent(response);
        const used = event.categories.filter((category) => category.kind === "used").reduce((sum, category) => sum + category.tokens, 0);

        expect(event.totalTokens).toBe(used);
    });

    it("컨텍스트 윈도우의 크기는 클로드 코드의 /context 가 분모로 그리는 rawMaxTokens 에서 읽는다", () =>
    {
        expect(contextUsageEvent({ ...response, maxTokens: 967000, rawMaxTokens: 1000000 }).maxTokens).toBe(1000000);
        expect(contextUsageEvent(response).maxTokens).toBe(1000000);
    });

    it("MCP 도구 · 메모리 파일 · 에이전트는 화면이 쓰는 칸만 옮긴다", () =>
    {
        const event = contextUsageEvent({
            ...response,
            mcpTools: [{ name: "mcp__linear__list_issues", serverName: "linear", tokens: 812, isLoaded: true }],
            memoryFiles: [{ path: "/w/CLAUDE.md", type: "Project", tokens: 1200 }],
            agents: [{ agentType: "reviewer", source: "projectSettings", pluginId: "review@market", path: "/w/.claude/agents/reviewer.md", tokens: 90 }],
        });

        expect(event.mcpTools).toEqual([{ name: "mcp__linear__list_issues", serverName: "linear", tokens: 812 }]);
        expect(event.memoryFiles).toEqual([{ path: "/w/CLAUDE.md", type: "Project", tokens: 1200 }]);
        expect(event.agents).toEqual([{ agentType: "reviewer", source: "projectSettings", tokens: 90 }]);
    });

    it("옮긴 이벤트는 녹화에 적었다가 그대로 다시 읽힌다", () =>
    {
        const places = { cwd: "/w", root: "/r" };
        const event = contextUsageEvent(response);
        const text = [
            encodeLine({ kind: "header", version: 1, prompt: "한 줄로 인사해 줘", model: "claude-haiku-5-5", recordedAt: "2026-11-05T00:54:00.000Z", sdkVersion: "0.3.318" }, places),
            encodeLine({ kind: "event", at: 2277, event, raw: response }, places),
        ].join("\n");
        const read = decodeRecording(text, places);

        expect(read.ok && read.recording.entries[0]?.event).toEqual(event);
    });
});

describe("문맥을 재기", () =>
{
    it("SDK 가 답하면 그 응답을 돌려준다", async () =>
    {
        await expect(measureContext({ getContextUsage: async () => response })).resolves.toBe(response);
    });

    it("SDK 가 답하지 못하면 이벤트 없이 넘어가도록 아무것도 돌려주지 않는다", async () =>
    {
        await expect(measureContext({ getContextUsage: async () => Promise.reject(new Error("Query closed before response received")) })).resolves.toBeUndefined();
    });

    it("정한 시간 안에 답하지 않으면 더 기다리지 않고 아무것도 돌려주지 않는다", async () =>
    {
        const never = new Promise<SDKControlGetContextUsageResponse>(() => undefined);

        await expect(measureContext({ getContextUsage: async () => never }, 20)).resolves.toBeUndefined();
    });
});
