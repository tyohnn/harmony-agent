import { describe, expect, it } from "vitest";

import { viewParamsOf, viewQuery } from "./view";

describe("내 항목 / 스토어의 주소", () =>
{
    it("view 가 store 가 아니면 내 항목이고 검색은 비어 있다", () =>
    {
        expect(viewParamsOf({})).toEqual({ view: "mine", query: "" });
        expect(viewParamsOf({ view: "other" })).toEqual({ view: "mine", query: "" });
        expect(viewParamsOf({ view: "store", q: "노션" })).toEqual({ view: "store", query: "노션" });
    });

    it("내 항목과 빈 검색은 주소에 적지 않는다", () =>
    {
        expect(viewQuery({ view: "mine", query: "" })).toBe("");
        expect(viewQuery({ view: "store", query: "" })).toBe("?view=store");
        expect(viewQuery({ view: "mine", query: "a b" })).toBe("?q=a+b");
    });
});
