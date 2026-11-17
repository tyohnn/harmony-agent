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

    it("정렬과 펼친 묶음은 알려진 값만 읽고 처음 값은 적지 않는다", () =>
    {
        expect(viewParamsOf({ view: "store", sort: "recent", section: "new" })).toEqual({ view: "store", query: "", sort: "recent", section: "new" });
        expect(viewParamsOf({ sort: "installs", section: "x" })).toEqual({ view: "mine", query: "" });
        expect(viewQuery({ view: "store", query: "", sort: "name", section: "popular" })).toBe("?view=store&sort=name&section=popular");
    });

    it("카테고리는 표 안의 값만 읽고 주소에 적는다", () =>
    {
        expect(viewParamsOf({ view: "store", category: "디자인" })).toEqual({ view: "store", query: "", category: "디자인" });
        expect(viewParamsOf({ category: "아무거나" })).toEqual({ view: "mine", query: "" });
        expect(viewQuery({ view: "store", query: "", category: "디자인" })).toBe("?view=store&category=%EB%94%94%EC%9E%90%EC%9D%B8");
    });

    it("갈래 칩은 커넥터 · 스킬만 읽고, 스토어든 내 앱이든 주소에 적는다 — 전체가 처음이다", () =>
    {
        expect(viewParamsOf({ view: "store", kind: "skills" })).toEqual({ view: "store", query: "", kind: "skills" });
        expect(viewParamsOf({ view: "store", kind: "apps" })).toEqual({ view: "store", query: "" });
        expect(viewQuery({ view: "store", query: "노션", kind: "connectors" })).toBe("?view=store&kind=connectors&q=%EB%85%B8%EC%85%98");
        expect(viewQuery({ view: "mine", query: "", kind: "skills" })).toBe("?kind=skills");
    });
});
