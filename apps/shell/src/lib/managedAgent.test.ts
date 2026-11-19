import { blankConfig, harmonyConfig } from "@os-playground/agents";
import { describe, expect, it } from "vitest";

import { agentSpaceReadOnly, deployedAgents, orgDefinitions } from "./managedAgent";

describe("조직의 에이전트 정의 목록", () =>
{
    it("하모니의 에이전트 정의는 빠진다 — 하모니는 운영의 에이전트라 탐색 · 멀티에이전트 · 배포하기의 선택지에 서지 않는다", () =>
    {
        const rows = [{ id: "a1", config: blankConfig("카피") }, { id: "a2", config: harmonyConfig() }, { id: "a3", config: blankConfig("리서처") }];

        expect(orgDefinitions(rows).map((row) => row.id)).toEqual(["a1", "a3"]);
    });
});

describe("배포된 에이전트의 선택지", () =>
{
    it("하모니의 내부 줄은 빠진다 — 하모니는 배포된 에이전트로 보이지 않는다", () =>
    {
        expect(deployedAgents([{ id: "d1" }, { id: "h", harmony: true }, { id: "d2", harmony: false }]).map((choice) => choice.id)).toEqual(["d1", "d2"]);
    });
});

describe("에이전트 공간의 읽기 전용 안내", () =>
{
    it("하모니의 공간은 조직 소유자에게도 읽기 전용이고 운영이 관리한다고 알린다", () =>
    {
        expect(agentSpaceReadOnly({ owner: true, harmony: true })).toBe("하모니의 공간은 운영이 관리해요. 읽기만 할 수 있어요.");
        expect(agentSpaceReadOnly({ owner: false, harmony: true })).toBe("하모니의 공간은 운영이 관리해요. 읽기만 할 수 있어요.");
    });

    it("다른 배포된 에이전트의 공간은 소유자에게 열리고, 소유자가 아니면 소유자만 쓴다고 알린다", () =>
    {
        expect(agentSpaceReadOnly({ owner: true, harmony: false })).toBeUndefined();
        expect(agentSpaceReadOnly({ owner: false, harmony: false })).toBe("조직 소유자만 파일을 업로드하고 만들 수 있어요.");
    });
});
