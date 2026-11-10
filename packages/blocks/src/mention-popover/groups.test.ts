import { describe, expect, it } from "vitest";

import { startsGroup } from "./groups";

describe("멘션 팝오버의 묶음 머리", () =>
{
    it("첫 줄과 묶음이 바뀌는 줄에만 머리가 선다", () =>
    {
        const items = [{ group: "에이전트" }, { group: "에이전트" }, { group: "사람" }, { group: "에이전트" }];

        expect(items.map((_, index) => startsGroup(items, index))).toEqual([true, false, true, true]);
    });

    it("묶음이 없는 줄에는 머리가 서지 않는다", () =>
    {
        expect([{}, {}].map((_, index, items) => startsGroup(items, index))).toEqual([false, false]);
    });
});
