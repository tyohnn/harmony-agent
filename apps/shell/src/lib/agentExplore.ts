/**
 * 에이전트 탐색 화면(`/agents`, 2026-11-11)의 순수 규칙. Grok 의 봇 마켓플레이스를 따른다: 갈래 칩 · 검색 · 추천 넷 · 갈래마다의 줄 묶음.
 *
 * ⚠ 줄은 셋이다. 내가 만든 에이전트 정의는 「고용하기」로 그 에이전트 정의의 「에이전트 고용하기」에 가고, 조직에 공유된 게시본은 「고용하기」로
 *    그 게시본의 고용하기에 가며, 템플릿은 「추가」로 내 에이전트가 된 뒤 에이전트 고용하기에 간다.
 * ⚠ 갈래 「내 에이전트」(`mine`)는 내가 만든 정의만이다(2026-11-20, 정의는 만든 사람의 것). 남이 만든 정의는 조직 소유자에게도 서지 않는다.
 * ⚠ 갈래 「우리 조직」(`org`)은 같은 조직의 게시 중인 게시본이고 내가 올린 것도 선다(2026-11-23, `docs/decisions/2026-11-23-에이전트는-게시본으로-조직에-공유하고-그대로-고용한다.md`).
 * ⚠ 보관한 에이전트는 탐색에 서지 않는다. 보관한 에이전트 정의는 새로 고용하지 못한다.
 */
export type ExploreCategory = "mine" | "org" | "engineering" | "docs" | "operations" | "research";

export type ExploreTab = "all" | ExploreCategory;

export const EXPLORE_TABS: ReadonlyArray<{ readonly id: ExploreTab; readonly label: string }> = [
    { id: "all", label: "전체" },
    { id: "mine", label: "내 에이전트" },
    { id: "org", label: "우리 조직" },
    { id: "engineering", label: "개발" },
    { id: "docs", label: "문서" },
    { id: "operations", label: "운영" },
    { id: "research", label: "리서치" },
];

export type ExploreItem =
    | { readonly kind: "agent"; readonly id: string; readonly name: string; readonly description?: string; readonly deployments: number; readonly category: "mine" }
    | { readonly kind: "listing"; readonly id: string; readonly name: string; readonly description?: string; readonly mine: boolean; readonly category: "org" }
    | { readonly kind: "template"; readonly id: string; readonly name: string; readonly description: string; readonly category: TemplateCategory };

/** 템플릿이 서는 갈래. 「내 에이전트」 · 「우리 조직」은 사람이 만든 것이 선다 */
export type TemplateCategory = Exclude<ExploreCategory, "mine" | "org">;

/** 조직에 공유된 게시본 한 줄(`GET /api/agent-listings`) */
export interface ExploreListing
{
    readonly id: string;
    readonly name: string;
    readonly description?: string;
    /** 내가 올린 게시본인가 */
    readonly mine: boolean;
}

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
    readonly category: TemplateCategory;
}

/** 탐색의 줄 전부. 내 에이전트(보관한 것은 빼고 이름 차례)가 먼저, 그다음 우리 조직의 게시본(이름 차례), 그다음 템플릿(받은 턴)이다 */
export const exploreItems = (agents: ReadonlyArray<ExploreAgent>, templates: ReadonlyArray<ExploreTemplate>, listings: ReadonlyArray<ExploreListing> = []): ReadonlyArray<ExploreItem> => [
    ...agents
        .filter((agent) => agent.archived !== true)
        .map((agent): ExploreItem => ({ kind: "agent", id: agent.id, name: agent.name, ...(agent.description === undefined ? {} : { description: agent.description }), deployments: agent.deployments, category: "mine" }))
        .sort((left, right) => left.name.localeCompare(right.name, "ko")),
    ...listings
        .map((listing): ExploreItem => ({ kind: "listing", id: listing.id, name: listing.name, ...(listing.description === undefined ? {} : { description: listing.description }), mine: listing.mine, category: "org" }))
        .sort((left, right) => left.name.localeCompare(right.name, "ko")),
    ...templates.map((template): ExploreItem => ({ kind: "template", id: template.key, name: template.title, description: template.description, category: template.category })),
];

/** 추천 넷. 내가 고용한 에이전트가 많은 에이전트가 먼저 서고(고용한 에이전트가 없는 것은 추천하지 않는다), 모자라면 템플릿으로 채운다 */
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
 * 선택한 칩의 묶음들. 「전체」는 갈래마다 한 묶음(줄이 없는 템플릿 갈래와 「우리 조직」은 빠지지만 「내 에이전트」는 비어도 선다. 읽는 동안 그 자리가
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
        .filter((section) => section.items.length > 0 || tab !== "all" || section.category === "mine");

/** 얼굴의 색과 모양을 선택하는 수. 이름이 같으면 늘 같다 */
export const avatarSeed = (name: string): number => [...name].reduce((hash, char) => (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0, 7);
