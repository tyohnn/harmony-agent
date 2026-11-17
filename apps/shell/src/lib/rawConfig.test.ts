import { describe, expect, it } from "vitest";

import { blankConfig } from "@os-playground/agents";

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

    it("JSON 이 아닌 텍스트는 이유와 함께 거절한다", () =>
    {
        const result = parseRawConfig("{ name: ");

        expect(result).toEqual({ ok: false, error: expect.stringContaining("JSON") });
    });

    it("JSON 이어도 정의의 모양이 아니면(이름이나 모델이 없으면) 거절한다", () =>
    {
        expect(parseRawConfig("{}").ok).toBe(false);
        expect(parseRawConfig(JSON.stringify({ ...blankConfig("가"), tools: "x" })).ok).toBe(false);
    });
});
