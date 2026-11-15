import { STORE_CATEGORIES } from "@os-playground/apps";

/** 사용자 지정 · 앱 화면의 「내 항목 / 스토어」와 검색을 읽는다. `view` 는 경로가 정한 보기(`/explore` 면 `store`)를 넘긴다. 알 수 없는 값은 내 항목 · 빈 검색이다 */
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
}

export const viewParamsOf = (search: { readonly view?: string | undefined; readonly q?: string | undefined; readonly sort?: string | undefined; readonly section?: string | undefined; readonly category?: string | undefined }): ViewParams => ({
    view: search.view === "store" ? "store" : "mine",
    query: search.q ?? "",
    ...(search.sort === "popular" || search.sort === "recent" || search.sort === "name" ? { sort: search.sort } : {}),
    ...(search.section === "new" || search.section === "popular" ? { section: search.section } : {}),
    ...(search.category !== undefined && (STORE_CATEGORIES as ReadonlyArray<string>).includes(search.category) ? { category: search.category } : {}),
});

/**
 * 「탐색」(스토어) 보기는 주소의 경로 끝 `/explore` 다(2026-11-15). 질의(`?view=store`)였을 때는 미리 굽는 틀이 보기를 몰라 처음 열면
 * 「내 항목」이 잠깐 섰다. 경로는 틀을 구울 때도 보이므로 처음부터 맞는 보기가 선다. 옛 질의 주소는 `next.config.ts` 가 이리로 보낸다.
 */
export const EXPLORE = "/explore";

/** 주소의 경로가 가리키는 보기 */
export const viewOfPath = (pathname: string): ViewParams["view"] => (pathname.endsWith(EXPLORE) ? "store" : "mine");

/** 지금 경로에서 보기 · 검색 · 정렬 · 카테고리 · 펼친 묶음을 바꾼 주소. 경로 끝의 `/explore` 를 보기대로 붙이거나 뗀다 */
export const viewHref = (pathname: string, params: ViewParams): string =>
{
    const base = pathname.endsWith(EXPLORE) ? pathname.slice(0, -EXPLORE.length) : pathname;

    return `${base}${params.view === "store" ? EXPLORE : ""}${viewQuery(params)}`;
};

/** 검색 · 정렬 · 카테고리 · 펼친 묶음을 주소 뒤의 질의로 접는다. 보기는 경로가 맡고(`viewHref`), 빈 검색은 적지 않는다 */
export const viewQuery = (params: ViewParams): string =>
{
    const query = new URLSearchParams();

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
