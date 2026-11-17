import { describe, expect, it } from "vitest";

import { changeLabel, toolList } from "./evals";

describe("평가의 텍스트", () =>
{
    it("지난 실행과 비교한 바뀜은 새로 실패 · 새로 통과 · 새 케이스만 적는다", () =>
    {
        expect(changeLabel("new-fail")).toBe("새로 실패");
        expect(changeLabel("new-pass")).toBe("새로 통과");
        expect(changeLabel("new-case")).toBe("새 케이스");
        expect(changeLabel("still-pass")).toBeUndefined();
        expect(changeLabel(undefined)).toBeUndefined();
    });

    it("도구 이름은 쉼표나 띄어쓰기로 나눠 적는다", () =>
    {
        expect(toolList("list_cards, add_card  done")).toEqual(["list_cards", "add_card", "done"]);
        expect(toolList("  ")).toEqual([]);
    });
});
