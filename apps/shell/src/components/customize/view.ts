import { STORE_CATEGORIES } from "@os-playground/apps";

/** 사용자 지정 · 앱 화면의 「내 항목 / 스토어」와 검색을 주소(`?view=store&q=`)에서 읽는다. 알 수 없는 값은 내 항목 · 빈 검색이다 */
export interface ViewParams
{
    readonly view: "mine" | "store";
    readonly query: string;
    /** 탐색의 정렬(`?sort=`). 설치 많은 순이 처음이라 적지 않으면 그것이다 */
    readonly sort?: "popular" | "recent" | "name";
    /** 탐색에서 「모두 보기」로 한 묶음만 펼친 것(`?section=`) */
    readonly section?: "new" | "popular";
    /** 탐색의 카테고리 필터(`?category=`). 표 안의 값만 읽고 없으면 「모든 카테고리」다 */
    readonly category?: string;
    /** 「앱」 스토어의 갈래(`?kind=`, 2026-11-16). 앱이 처음이라 적지 않으면 그것이다 */
    readonly kind?: "connectors" | "skills";
}

export const viewParamsOf = (search: { readonly view?: string | undefined; readonly q?: string | undefined; readonly sort?: string | undefined; readonly section?: string | undefined; readonly category?: string | undefined; readonly kind?: string | undefined }): ViewParams => ({
    view: search.view === "store" ? "store" : "mine",
    query: search.q ?? "",
    ...(search.sort === "popular" || search.sort === "recent" || search.sort === "name" ? { sort: search.sort } : {}),
    ...(search.section === "new" || search.section === "popular" ? { section: search.section } : {}),
    ...(search.category !== undefined && (STORE_CATEGORIES as ReadonlyArray<string>).includes(search.category) ? { category: search.category } : {}),
    ...(search.kind === "connectors" || search.kind === "skills" ? { kind: search.kind } : {}),
});

/** 보기와 검색을 주소 뒤의 질의로 접는다. 내 항목 · 빈 검색은 적지 않는다 */
export const viewQuery = (params: ViewParams): string =>
{
    const query = new URLSearchParams();

    if (params.view === "store")
    {
        query.set("view", "store");
    }

    if (params.view === "store" && params.kind !== undefined)
    {
        query.set("kind", params.kind);
    }

    if (params.query !== "")
    {
        query.set("q", params.query);
    }

    if (params.sort !== undefined)
    {
        query.set("sort", params.sort);
    }

    if (params.category !== undefined)
    {
        query.set("category", params.category);
    }

    if (params.section !== undefined)
    {
        query.set("section", params.section);
    }

    const text = query.toString();

    return text === "" ? "" : `?${text}`;
};
