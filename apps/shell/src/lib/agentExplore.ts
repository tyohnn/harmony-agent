/**
 * 에이전트 탐색 화면(`/agents`, 2026-11-11)의 순수 규칙. Grok 의 봇 마켓플레이스를 따른다: 갈래 칩 · 검색 · 추천 넷 · 갈래마다의 줄 묶음.
 *
 * ⚠ 줄은 둘이다. 조직이 만든 에이전트 정의는 「배포하기」로 그 에이전트 정의의 「에이전트 배포하기」에 가고, 템플릿은 「추가」로 조직의 에이전트가 된 뒤 에이전트 배포하기에 간다.
 * ⚠ 보관한 에이전트는 탐색에 서지 않는다. 보관한 에이전트 정의는 새로 배포하지 못한다.
 */
export type ExploreCategory = "org" | "engineering" | "docs" | "operations" | "research";

export type ExploreTab = "all" | ExploreCategory;

export const EXPLORE_TABS: ReadonlyArray<{ readonly id: ExploreTab; readonly label: string }> = [
    { id: "all", label: "전체" },
    { id: "org", label: "우리 조직" },
    { id: "engineering", label: "개발" },
    { id: "docs", label: "문서" },
    { id: "operations", label: "운영" },
    { id: "research", label: "리서치" },
];

export type ExploreItem =
    | { readonly kind: "agent"; readonly id: string; readonly name: string; readonly description?: string; readonly deployments: number; readonly category: "org" }
    | { readonly kind: "template"; readonly id: string; readonly name: string; readonly description: string; readonly category: Exclude<ExploreCategory, "org"> };

export interface ExploreAgent
{
    readonly id: string;
    readonly name: string;
    readonly description?: string;
    readonly deployments: number;
    readonly archived?: boolean;
}

export interface ExploreTemplate
{
    readonly key: string;
    readonly title: string;
    readonly description: string;
    readonly category: Exclude<ExploreCategory, "org">;
}

/** 탐색의 줄 전부. 조직의 에이전트(보관한 것은 빼고 이름 차례)가 먼저, 그다음 템플릿(받은 턴)이다 */
export const exploreItems = (agents: ReadonlyArray<ExploreAgent>, templates: ReadonlyArray<ExploreTemplate>): ReadonlyArray<ExploreItem> => [
    ...agents
        .filter((agent) => agent.archived !== true)
        .map((agent): ExploreItem => ({ kind: "agent", id: agent.id, name: agent.name, ...(agent.description === undefined ? {} : { description: agent.description }), deployments: agent.deployments, category: "org" }))
        .sort((left, right) => left.name.localeCompare(right.name, "ko")),
    ...templates.map((template): ExploreItem => ({ kind: "template", id: template.key, name: template.title, description: template.description, category: template.category })),
];

/** 추천 넷. 조직에서 배포된 에이전트가 많은 에이전트가 먼저 서고(배포된 에이전트가 없는 것은 추천하지 않는다), 모자라면 템플릿으로 채운다 */
export const featuredItems = (items: ReadonlyArray<ExploreItem>, count = 4): ReadonlyArray<ExploreItem> =>
{
    const deployed = items
        .filter((item) => item.kind === "agent" && item.deployments > 0)
        .sort((left, right) => (right.kind === "agent" ? right.deployments : 0) - (left.kind === "agent" ? left.deployments : 0));

    return [...deployed, ...items.filter((item) => item.kind === "template")].slice(0, count);
};

/** 검색. 이름과 설명에서 대소문자 없이 찾는다. 빈 검색어는 모두다 */
export const matchesExplore = (item: ExploreItem, query: string): boolean =>
{
    const needle = query.trim().toLocaleLowerCase("ko");

    return needle === "" || `${item.name} ${item.description ?? ""}`.toLocaleLowerCase("ko").includes(needle);
};

export interface ExploreSection
{
    readonly category: ExploreCategory;
    readonly label: string;
    readonly items: ReadonlyArray<ExploreItem>;
    /** 묶음이 줄을 덜 보이고 있다. 「모두 보기」가 그 갈래 칩으로 간다 */
    readonly more: boolean;
}

/**
 * 선택한 칩의 묶음들. 「전체」는 갈래마다 한 묶음(줄이 없는 템플릿 갈래는 빠지지만 「우리 조직」은 비어도 선다. 읽는 동안 그 자리가
 * 막대로 서고, 다 읽은 뒤에 묶음이 끼어들어 화면이 밀리지 않는다. 묶음마다 `limit` 줄까지)이고, 갈래를 선택하면 그 갈래 한 패키지에 줄을 모두 보인다.
 */
export const exploreSections = (items: ReadonlyArray<ExploreItem>, tab: ExploreTab, limit = 6): ReadonlyArray<ExploreSection> =>
    EXPLORE_TABS
        .filter((entry): entry is { readonly id: ExploreCategory; readonly label: string } => entry.id !== "all" && (tab === "all" || entry.id === tab))
        .map((entry) =>
        {
            const inCategory = items.filter((item) => item.category === entry.id);
            const shown = tab === "all" ? inCategory.slice(0, limit) : inCategory;

            return { category: entry.id, label: entry.label, items: shown, more: shown.length < inCategory.length };
        })
        .filter((section) => section.items.length > 0 || tab !== "all" || section.category === "org");

/** 얼굴의 색과 모양을 선택하는 수. 이름이 같으면 늘 같다 */
export const avatarSeed = (name: string): number => [...name].reduce((hash, char) => (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0, 7);
