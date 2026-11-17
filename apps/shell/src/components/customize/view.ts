import { readConnectorFilter, STORE_CATEGORIES, type ConnectorFilter } from "@os-playground/apps";

/** 「내 항목 / 스토어」 가운데 하나 */
export type View = "mine" | "store";

/**
 * 사용자 지정(스킬 · 커넥터 · 팀 템플릿)은 탐색이 처음 보기이고 앱 화면은 내 항목이 처음 보기다. 주소에 `?view=` 가 없으면 그 화면의 처음 보기이고,
 * 처음이 아닌 보기를 고르면 주소에 적힌다(`?view=mine` · `?view=store`).
 */
export const CUSTOMIZE_VIEW: View = "store";

/** 사용자 지정 · 앱 화면의 「내 항목 / 스토어」와 검색을 주소(`?view=&q=`)에서 읽는다. 알 수 없는 값은 그 화면의 처음 보기 · 빈 검색이다 */
export interface ViewParams
{
    readonly view: View;
    readonly query: string;
    /** 탐색의 정렬(`?sort=`). 설치 많은 순이 처음이라 적지 않으면 그것이다 */
    readonly sort?: "popular" | "recent" | "name";
    /** 탐색에서 「모두 보기」로 한 그룹만 펼친 것(`?section=`) */
    readonly section?: "new" | "popular";
    /** 탐색의 카테고리 필터(`?category=`). 표 안의 값만 읽고 없으면 「모든 카테고리」다 */
    readonly category?: string;
    /** 커넥터 탐색의 필터(`?cgroup=` · `?ctag=` · `?ctype=`). 표 안의 값만 읽고, 걸린 것이 없으면 이 칸이 없다 */
    readonly connector?: ConnectorFilter;
}

const connectorOf = (search: { readonly cgroup?: string | undefined; readonly ctag?: string | undefined; readonly ctype?: string | undefined }): { readonly connector?: ConnectorFilter } =>
{
    const filter = readConnectorFilter(search);

    return Object.keys(filter).length === 0 ? {} : { connector: filter };
};

export const viewParamsOf = (search: { readonly view?: string | undefined; readonly q?: string | undefined; readonly sort?: string | undefined; readonly section?: string | undefined; readonly category?: string | undefined; readonly cgroup?: string | undefined; readonly ctag?: string | undefined; readonly ctype?: string | undefined }, fallback: View = "mine"): ViewParams => ({
    view: search.view === "store" || search.view === "mine" ? search.view : fallback,
    query: search.q ?? "",
    ...(search.sort === "popular" || search.sort === "recent" || search.sort === "name" ? { sort: search.sort } : {}),
    ...(search.section === "new" || search.section === "popular" ? { section: search.section } : {}),
    ...(search.category !== undefined && (STORE_CATEGORIES as ReadonlyArray<string>).includes(search.category) ? { category: search.category } : {}),
    ...connectorOf(search),
});

/** 보기와 검색을 주소 뒤의 질의로 접는다. 그 화면의 처음 보기(`fallback`) · 빈 검색은 적지 않는다 */
export const viewQuery = (params: ViewParams, fallback: View = "mine"): string =>
{
    const query = new URLSearchParams();

    if (params.view !== fallback)
    {
        query.set("view", params.view);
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

    // 커넥터 필터는 탐색에서만 건다. 내 항목으로 가면 지운다
    if (params.view === "store" && params.connector !== undefined)
    {
        if (params.connector.group !== undefined && params.connector.tag !== undefined)
        {
            query.set("cgroup", params.connector.group);
            query.set("ctag", params.connector.tag);
        }

        if (params.connector.type !== undefined && params.connector.type !== "all")
        {
            query.set("ctype", params.connector.type);
        }
    }

    if (params.section !== undefined)
    {
        query.set("section", params.section);
    }

    const text = query.toString();

    return text === "" ? "" : `?${text}`;
};
