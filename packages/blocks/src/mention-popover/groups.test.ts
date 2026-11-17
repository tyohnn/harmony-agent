import { describe, expect, it } from "vitest";

import { startsGroup } from "./groups";

describe("멘션 팝오버의 그룹 헤더", () =>
{
    it("첫 줄과 그룹이 바뀌는 줄에만 헤더가 선다", () =>
    {
        const items = [{ group: "에이전트" }, { group: "에이전트" }, { group: "사람" }, { group: "에이전트" }];

        expect(items.map((_, index) => startsGroup(items, index))).toEqual([true, false, true, true]);
    });

    it("그룹이 없는 줄에는 헤더가 서지 않는다", () =>
    {
        expect([{}, {}].map((_, index, items) => startsGroup(items, index))).toEqual([false, false]);
    });
});
