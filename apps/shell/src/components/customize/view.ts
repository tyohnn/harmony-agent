/** 사용자 지정 · 앱 화면의 「내 항목 / 스토어」와 검색을 주소(`?view=store&q=`)에서 읽는다. 알 수 없는 값은 내 항목 · 빈 검색이다 */
export interface ViewParams
{
    readonly view: "mine" | "store";
    readonly query: string;
}

export const viewParamsOf = (search: { readonly view?: string | undefined; readonly q?: string | undefined }): ViewParams => ({
    view: search.view === "store" ? "store" : "mine",
    query: search.q ?? "",
});

/** 보기와 검색을 주소 뒤의 질의로 접는다. 내 항목 · 빈 검색은 적지 않는다 */
export const viewQuery = (params: ViewParams): string =>
{
    const query = new URLSearchParams();

    if (params.view === "store")
    {
        query.set("view", "store");
    }

    if (params.query !== "")
    {
        query.set("q", params.query);
    }

    const text = query.toString();

    return text === "" ? "" : `?${text}`;
};
