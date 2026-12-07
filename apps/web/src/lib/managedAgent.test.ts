import { blankConfig, harmonyConfig } from "@os-playground/agents";
import { describe, expect, it } from "vitest";

import { deployedAgents, orgDefinitions } from "./managedAgent";

describe("조직의 에이전트 정의 목록", () =>
{
    it("하모니의 에이전트 정의는 빠진다 — 하모니는 운영의 에이전트라 탐색 · 멀티에이전트 · 고용하기의 선택지에 서지 않는다", () =>
    {
        const rows = [{ id: "a1", config: blankConfig("카피") }, { id: "a2", config: harmonyConfig() }, { id: "a3", config: blankConfig("리서처") }];

        expect(orgDefinitions(rows).map((row) => row.id)).toEqual(["a1", "a3"]);
    });
});

describe("고용한 에이전트의 선택지", () =>
{
    it("하모니의 내부 줄은 빠진다 — 하모니는 고용한 에이전트로 보이지 않는다", () =>
    {
        expect(deployedAgents([{ id: "d1" }, { id: "h", harmony: true }, { id: "d2", harmony: false }]).map((choice) => choice.id)).toEqual(["d1", "d2"]);
    });
});
