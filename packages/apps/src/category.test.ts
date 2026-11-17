import { describe, expect, it } from "vitest";

import { categoriesOf, categoryChip, readCategories, STORE_CATEGORIES } from "./category";

describe("스토어 카테고리", () =>
{
    it("category 는 문자열 하나도 쉼표로 이은 문자열도 배열도 받아 목록으로 읽는다", () =>
    {
        expect(categoriesOf("디자인")).toEqual(["디자인"]);
        expect(categoriesOf("디자인, 코드 ")).toEqual(["디자인", "코드"]);
        expect(categoriesOf("디자인, 엔지니어링")).toEqual(["디자인", "엔지니어링"]);
        expect(categoriesOf(["마케팅", "글쓰기"])).toEqual(["마케팅", "글쓰기"]);
        expect(categoriesOf(undefined)).toEqual([]);
        expect(categoriesOf(42)).toEqual([]);
    });

    it("표에 없는 카테고리는 버리고 같은 것은 한 번만 두며 네 개를 넘으면 앞의 네 개만 둔다", () =>
    {
        expect(categoriesOf(["디자인", "없는 것", "디자인", "마케팅"])).toEqual(["디자인", "마케팅"]);
        expect(categoriesOf(STORE_CATEGORIES.slice(0, 6))).toEqual(STORE_CATEGORIES.slice(0, 4));
    });

    it("칩은 첫 카테고리와 나머지 수(+N)로 접는다", () =>
    {
        expect(categoryChip([])).toBeUndefined();
        expect(categoryChip(["디자인"])).toEqual({ first: "디자인", more: 0 });
        expect(categoryChip(["디자인", "코드", "웹사이트"])).toEqual({ first: "디자인", more: 2 });
    });

    it("옛 버전처럼 categories 가 없으면 category 문자열에서 읽는다", () =>
    {
        expect(readCategories({ categories: ["마케팅"], category: "디자인" })).toEqual(["마케팅"]);
        expect(readCategories({ category: "디자인" })).toEqual(["디자인"]);
        expect(readCategories({})).toEqual([]);
    });
});
