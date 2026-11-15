import { describe, expect, it } from "vitest";

import { viewHref, viewOfPath, viewParamsOf, viewQuery } from "./view";

describe("내 항목 / 스토어의 주소", () =>
{
    it("view 가 store 가 아니면 내 항목이고 검색은 비어 있다", () =>
    {
        expect(viewParamsOf({})).toEqual({ view: "mine", query: "" });
        expect(viewParamsOf({ view: "other" })).toEqual({ view: "mine", query: "" });
        expect(viewParamsOf({ view: "store", q: "노션" })).toEqual({ view: "store", query: "노션" });
    });

    it("보기는 질의에 적지 않고 빈 검색도 적지 않는다", () =>
    {
        expect(viewQuery({ view: "mine", query: "" })).toBe("");
        expect(viewQuery({ view: "store", query: "" })).toBe("");
        expect(viewQuery({ view: "mine", query: "a b" })).toBe("?q=a+b");
    });

    it("탐색은 경로 끝의 /explore 이고, 보기를 바꾸면 지금 경로에 그것을 붙이거나 뗀다", () =>
    {
        expect([viewOfPath("/customize/skills"), viewOfPath("/customize/skills/explore"), viewOfPath("/apps/explore")]).toEqual(["mine", "store", "store"]);
        expect(viewHref("/customize/skills", { view: "store", query: "노션" })).toBe("/customize/skills/explore?q=%EB%85%B8%EC%85%98");
        expect(viewHref("/customize/skills/explore", { view: "mine", query: "" })).toBe("/customize/skills");
        expect(viewHref("/customize/connectors/explore", { view: "store", query: "" })).toBe("/customize/connectors/explore");
    });

    it("정렬과 펼친 묶음은 알려진 값만 읽고 처음 값은 적지 않는다", () =>
    {
        expect(viewParamsOf({ view: "store", sort: "recent", section: "new" })).toEqual({ view: "store", query: "", sort: "recent", section: "new" });
        expect(viewParamsOf({ sort: "installs", section: "x" })).toEqual({ view: "mine", query: "" });
        expect(viewQuery({ view: "store", query: "", sort: "name", section: "popular" })).toBe("?sort=name&section=popular");
    });

    it("카테고리는 표 안의 값만 읽고 주소에 적는다", () =>
    {
        expect(viewParamsOf({ view: "store", category: "디자인" })).toEqual({ view: "store", query: "", category: "디자인" });
        expect(viewParamsOf({ category: "아무거나" })).toEqual({ view: "mine", query: "" });
        expect(viewQuery({ view: "store", query: "", category: "디자인" })).toBe("?category=%EB%94%94%EC%9E%90%EC%9D%B8");
    });
});
