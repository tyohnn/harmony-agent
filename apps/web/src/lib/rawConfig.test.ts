import { describe, expect, it } from "vitest";

import { blankConfig, expandedBody } from "@os-playground/agents";

import { parseRawConfig } from "./rawConfig";

describe("원본 고치기", () =>
{
    it("정의의 모양인 JSON 은 설정으로 읽는다", () =>
    {
        const config = { ...blankConfig("가"), model: { id: "claude-opus-5-5", speed: "fast" } };
        const result = parseRawConfig(JSON.stringify(config, null, 2));

        expect(result.ok).toBe(true);
        expect(result.ok && result.config.model.speed).toBe("fast");
    });

    it("JSON 이 아닌 글은 이유와 함께 거절한다", () =>
    {
        const result = parseRawConfig("{ name: ");

        expect(result).toEqual({ ok: false, error: expect.stringContaining("JSON") });
    });

    it("JSON 이어도 정의의 모양이 아니면(이름이나 모델이 없으면) 거절한다", () =>
    {
        expect(parseRawConfig("{}").ok).toBe(false);
        expect(parseRawConfig(JSON.stringify({ ...blankConfig("가"), tools: "x" })).ok).toBe(false);
    });

    it("앱을 펼친 원본을 다시 읽으면 펼친 칸(서버 · 도구 묶음 · 스킬)은 버려지고 에이전트 정의의 앱 칸만 남는다(2026-11-18)", () =>
    {
        const definition = { ...blankConfig("가"), apps: ["cards"] };
        const body = expandedBody(definition, [{ appId: "cards", url: "https://cards.example.com/mcp", skills: ["tidy"] }]);

        expect(parseRawConfig(JSON.stringify(body))).toEqual({ ok: true, config: definition });
    });
});
