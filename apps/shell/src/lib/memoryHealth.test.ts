import { describe, expect, it } from "vitest";

import { healthLabel, healthTone, statusLabel } from "./memoryHealth";

describe("메모리 탭의 말", () =>
{
    it("건강도의 제안은 해요체 한 줄이고 몇 개인지 센다", () =>
    {
        expect(healthLabel({ kind: "no_index" })).toBe("핵심 메모리(MEMORY.md)가 아직 없어요.");
        expect(healthLabel({ kind: "contested", paths: ["memory/a.md", "memory/b.md"] })).toBe("맞지 않는 내용이 2곳 있어요. 어느 쪽을 남길지 골라 주세요.");
        expect(healthLabel({ kind: "stale", paths: ["memory/a.md"] })).toBe("90일 넘게 읽거나 고치지 않은 파일이 1개 있어요.");
        expect(healthLabel({ kind: "no_description", paths: ["memory/a.md"] })).toBe("설명이 없는 파일이 1개 있어요. 설명이 있어야 에이전트가 언제 읽을지 알아요.");
        expect(healthLabel({ kind: "broken_link", names: ["배포", "결제"] })).toBe("MEMORY.md 가 가리키는 파일을 찾지 못했어요: 배포, 결제");
        expect(healthLabel({ kind: "orphan", paths: ["memory/a.md"] })).toBe("MEMORY.md 가 가리키지 않는 파일이 1개 있어요.");
        expect(healthLabel({ kind: "overflow", count: 3 })).toBe("파일이 많아 3개는 대화에 싣지 못해요.");
    });

    it("상태는 지금이면 표시가 없고, 고정한 파일은 「고정」이다", () =>
    {
        expect(statusLabel("active", false)).toBeUndefined();
        expect(statusLabel("active", true)).toBe("고정");
        expect(["contested", "stale", "deprecated", "archived"].map((status) => statusLabel(status as "contested", false))).toEqual(["충돌", "낡음", "폐기", "보관"]);
    });

    it("점수는 80 이상이 좋음, 50 이상이 보통, 그 아래가 손볼 때다", () =>
    {
        expect([100, 80, 79, 50, 49].map(healthTone)).toEqual(["좋아요", "좋아요", "보통이에요", "보통이에요", "손볼 때예요"]);
    });
});
