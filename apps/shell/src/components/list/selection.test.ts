import { describe, expect, it } from "vitest";

import { headerState, prune, toggleAll, toggleId } from "./selection";

describe("줄 선택", () =>
{
    it("줄을 누를 때마다 선택했다 풀었다 한다", () =>
    {
        const once = toggleId(new Set(), "a");

        expect([...once]).toEqual(["a"]);
        expect([...toggleId(once, "a")]).toEqual([]);
    });

    it("헤더 칸은 아무것도 없으면 꺼짐, 일부면 섞임, 모두면 켜짐이다", () =>
    {
        expect(headerState(new Set(), ["a", "b"])).toBe(false);
        expect(headerState(new Set(["a"]), ["a", "b"])).toBe("mixed");
        expect(headerState(new Set(["a", "b"]), ["a", "b"])).toBe(true);
    });

    it("헤더 칸을 누르면 보이는 줄을 모두 선택하고, 모두 선택했으면 모두 푼다", () =>
    {
        const all = toggleAll(new Set(["a"]), ["a", "b", "c"]);

        expect([...all]).toEqual(["a", "b", "c"]);
        expect([...toggleAll(all, ["a", "b", "c"])]).toEqual([]);
    });

    it("보이지 않게 된 줄은 선택한 채로 두지 않는다", () =>
    {
        expect([...prune(new Set(["a", "b"]), ["b", "c"])]).toEqual(["b"]);

        const same = new Set(["a"]);

        expect(prune(same, ["a"])).toBe(same);
    });
});
