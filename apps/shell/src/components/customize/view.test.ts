import { describe, expect, it } from "vitest";

import { CUSTOMIZE_VIEW, viewParamsOf, viewQuery } from "./view";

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

    it("사용자 지정은 view 가 없거나 알 수 없으면 탐색이고 내 항목은 ?view=mine 으로 적는다", () =>
    {
        expect(viewParamsOf({}, CUSTOMIZE_VIEW)).toEqual({ view: "store", query: "" });
        expect(viewParamsOf({ view: "other" }, CUSTOMIZE_VIEW)).toEqual({ view: "store", query: "" });
        expect(viewParamsOf({ view: "mine" }, CUSTOMIZE_VIEW)).toEqual({ view: "mine", query: "" });
        expect(viewQuery({ view: "store", query: "" }, CUSTOMIZE_VIEW)).toBe("");
        expect(viewQuery({ view: "mine", query: "" }, CUSTOMIZE_VIEW)).toBe("?view=mine");
        expect(viewQuery({ view: "store", query: "a b", sort: "name" }, CUSTOMIZE_VIEW)).toBe("?q=a+b&sort=name");
    });

    it("앱 화면은 view 가 없으면 내 항목이다", () =>
    {
        expect(viewParamsOf({ view: "store" })).toEqual({ view: "store", query: "" });
        expect(viewParamsOf({ view: "mine" })).toEqual({ view: "mine", query: "" });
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

    it("커넥터 필터는 cgroup · ctag · ctype 에서 표 안의 값만 읽는다", () =>
    {
        expect(viewParamsOf({ cgroup: "topic", ctag: "코드", ctype: "verified" }, CUSTOMIZE_VIEW)).toEqual({ view: "store", query: "", connector: { group: "topic", tag: "코드", type: "verified" } });
        expect(viewParamsOf({ cgroup: "topic", ctag: "엔지니어링" }, CUSTOMIZE_VIEW)).toEqual({ view: "store", query: "" });
        expect(viewParamsOf({ ctype: "nope", cgroup: "x" }, CUSTOMIZE_VIEW)).toEqual({ view: "store", query: "" });
    });

    it("커넥터 필터는 탐색의 주소에만 적고 내 항목으로 가면 적지 않는다", () =>
    {
        const connector = { group: "department", tag: "엔지니어링", type: "custom" } as const;

        expect(viewQuery({ view: "store", query: "", connector }, CUSTOMIZE_VIEW)).toBe("?cgroup=department&ctag=%EC%97%94%EC%A7%80%EB%8B%88%EC%96%B4%EB%A7%81&ctype=custom");
        expect(viewQuery({ view: "mine", query: "", connector }, CUSTOMIZE_VIEW)).toBe("?view=mine");
        expect(viewQuery({ view: "store", query: "노션", connector: { type: "verified" } }, CUSTOMIZE_VIEW)).toBe("?q=%EB%85%B8%EC%85%98&ctype=verified");
    });
});
