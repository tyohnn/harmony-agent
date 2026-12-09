import { MARKET_CATEGORIES, type MarketCategory } from "@os-playground/agents";

import { MARKET_CATEGORY_LABELS } from "./agentMarket";

/**
 * 에이전트 탐색 화면(`/agents`, 2026-11-11)의 순수 규칙. Grok 의 봇 마켓플레이스를 따른다: 갈래 칩 · 검색 · 추천 넷 · 갈래마다의 줄 묶음.
 *
 * ⚠ 줄은 셋이다. 내가 만든 에이전트 정의는 「고용하기」로 그 에이전트 정의의 「에이전트 고용하기」에 가고, 조직에 공유된 게시본은 그 게시본의 고용하기에,
 *    마켓플레이스의 게시본(2026-11-23)은 마켓의 고용하기(`/agents/market/[id]`)에 간다. 모두 사본 없이 그대로 고용한다.
 * ⚠ 예전에 코드에 박혀 있던 템플릿(「추가」로 내 정의를 만들던 줄)은 운영이 올린 마켓 게시본으로 옮겼다(2026-11-23). 받는 쪽에는 다른 마켓 게시본과 같게 선다.
 * ⚠ 갈래 「내 에이전트」(`mine`)는 내가 만든 정의만이다(2026-11-20). 「우리 조직」(`org`)은 같은 조직의 게시 중인 조직 공유 게시본이다(2026-11-23).
 *    개발 · 문서 · 운영 · 리서치는 마켓 게시본의 갈래이고, 한 게시본이 여러 갈래에 선다.
 * ⚠ 보관한 에이전트는 탐색에 서지 않는다. 보관한 에이전트 정의는 새로 고용하지 못한다.
 */
export type ExploreCategory = "mine" | "org" | MarketCategory;

export type ExploreTab = "all" | ExploreCategory;

export const EXPLORE_TABS: ReadonlyArray<{ readonly id: ExploreTab; readonly label: string }> = [
    { id: "all", label: "전체" },
    { id: "mine", label: "내 에이전트" },
    { id: "org", label: "우리 조직" },
    ...MARKET_CATEGORIES.map((category) => ({ id: category, label: MARKET_CATEGORY_LABELS[category] })),
];

export type ExploreItem =
    | { readonly kind: "agent"; readonly id: string; readonly name: string; readonly description?: string; readonly deployments: number; readonly categories: ReadonlyArray<ExploreCategory> }
    | { readonly kind: "listing"; readonly id: string; readonly name: string; readonly description?: string; readonly mine: boolean; readonly categories: ReadonlyArray<ExploreCategory> }
    | { readonly kind: "market"; readonly id: string; readonly name: string; readonly description?: string; readonly publisherName: string; readonly operator: boolean; readonly mine: boolean; readonly categories: ReadonlyArray<ExploreCategory> };

/** 조직에 공유된 게시본 한 줄(`GET /api/agent-listings`) */
export interface ExploreListing
{
    readonly id: string;
    readonly name: string;
    readonly description?: string;
    /** 내가 올린 게시본인가 */
    readonly mine: boolean;
}

/** 마켓플레이스의 게시본 한 줄(`GET /api/agent-market`) */
export interface ExploreMarket
{
    readonly id: string;
    readonly name: string;
    readonly description?: string;
    readonly categories: ReadonlyArray<MarketCategory>;
    readonly publisherName: string;
    readonly operator: boolean;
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

const byName = (left: { readonly name: string }, right: { readonly name: string }): number => left.name.localeCompare(right.name, "ko");

/**
 * 탐색의 줄 전부. 내 에이전트(보관한 것은 빼고 이름 차례)가 먼저, 그다음 우리 조직의 게시본(이름 차례), 그다음 마켓 게시본이다.
 * 마켓은 운영이 올린 것이 받은 차례로 먼저 서고, 다른 조직이 올린 것은 이름 차례로 뒤따른다.
 */
export const exploreItems = (agents: ReadonlyArray<ExploreAgent>, market: ReadonlyArray<ExploreMarket>, listings: ReadonlyArray<ExploreListing> = []): ReadonlyArray<ExploreItem> => [
    ...agents
        .filter((agent) => agent.archived !== true)
        .map((agent): ExploreItem => ({ kind: "agent", id: agent.id, name: agent.name, ...(agent.description === undefined ? {} : { description: agent.description }), deployments: agent.deployments, categories: ["mine"] }))
        .sort(byName),
    ...listings
        .map((listing): ExploreItem => ({ kind: "listing", id: listing.id, name: listing.name, ...(listing.description === undefined ? {} : { description: listing.description }), mine: listing.mine, categories: ["org"] }))
        .sort(byName),
    ...[...market.filter((entry) => entry.operator), ...market.filter((entry) => !entry.operator).sort(byName)]
        .map((entry): ExploreItem => ({
            kind: "market",
            id: entry.id,
            name: entry.name,
            ...(entry.description === undefined ? {} : { description: entry.description }),
            publisherName: entry.publisherName,
            operator: entry.operator,
            mine: entry.mine,
            categories: entry.categories,
        })),
];

/** 추천 넷. 내가 고용한 에이전트가 많은 내 에이전트가 먼저 서고(고용한 에이전트가 없는 것은 추천하지 않는다), 모자라면 마켓 게시본으로 채운다 */
export const featuredItems = (items: ReadonlyArray<ExploreItem>, count = 4): ReadonlyArray<ExploreItem> =>
{
    const deployed = items
        .filter((item) => item.kind === "agent" && item.deployments > 0)
        .sort((left, right) => (right.kind === "agent" ? right.deployments : 0) - (left.kind === "agent" ? left.deployments : 0));

    return [...deployed, ...items.filter((item) => item.kind === "market")].slice(0, count);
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
 * 선택한 칩의 묶음들. 「전체」는 갈래마다 한 묶음(줄이 없는 갈래는 빠지지만 「내 에이전트」는 비어도 선다. 묶음마다 `limit` 줄까지)이고,
 * 갈래를 선택하면 그 갈래 한 묶음에 줄을 모두 보인다. 읽는 동안(`loading`)에는 「우리 조직」 밖의 갈래가 모두 막대로 서서 다 읽은 뒤의 자리와 가깝다.
 */
export const exploreSections = (items: ReadonlyArray<ExploreItem>, tab: ExploreTab, limit = 6, loading = false): ReadonlyArray<ExploreSection> =>
    EXPLORE_TABS
        .filter((entry): entry is { readonly id: ExploreCategory; readonly label: string } => entry.id !== "all" && (tab === "all" || entry.id === tab))
        .map((entry) =>
        {
            const inCategory = items.filter((item) => item.categories.includes(entry.id));
            const shown = tab === "all" ? inCategory.slice(0, limit) : inCategory;

            return { category: entry.id, label: entry.label, items: shown, more: shown.length < inCategory.length };
        })
        .filter((section) => section.items.length > 0 || tab !== "all" || section.category === "mine" || (loading && section.category !== "org"));

/** 얼굴의 색과 모양을 선택하는 수. 이름이 같으면 늘 같다 */
export const avatarSeed = (name: string): number => [...name].reduce((hash, char) => (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0, 7);
