import type { MarketCategory, MarketListing, MarketListingVersion } from "./agent-market";
import type { AgentConfig } from "./definition";

/** 사람이 마켓에 한 버전을 올릴 때 받는 칸. 원본 정의의 한 버전과 그 설정의 사본이다 */
export interface NewMarketVersion
{
    /** 처음 올릴 때 쓸 번호. 그 정의의 마켓 게시본이 이미 있으면 그 줄을 다시 쓰고 이 번호는 버린다 */
    readonly id: string;
    readonly agentId: string;
    readonly publishedBy: string;
    readonly version: number;
    readonly config: AgentConfig;
    readonly categories: ReadonlyArray<MarketCategory>;
    readonly now: string;
}

/** 운영의 게시본을 맞출 때 받는 칸(`operator-agents.ts`). 열쇠마다 한 줄이다 */
export interface OperatorMarketListing
{
    /** 처음 세울 때 쓸 번호 */
    readonly id: string;
    readonly key: string;
    readonly config: AgentConfig;
    readonly categories: ReadonlyArray<MarketCategory>;
    readonly now: string;
}

export interface MarketDecision
{
    readonly review: "approved" | "rejected";
    readonly by: string;
    readonly now: string;
    /** 거절할 때의 이유. 거절에는 늘 있다(커널이 본다) */
    readonly reason?: string;
}

export interface MarketListingFilter
{
    /** 모든 조직에 서 있는 줄만(거두지 않았고 통과한 버전이 있다) */
    readonly standing?: boolean;
    /** 마지막으로 올린 버전이 심사 중인 줄만(거둔 줄은 빼고) */
    readonly inReview?: boolean;
}

/**
 * Store 포트 가운데 에이전트 마켓플레이스(2026-11-23, `agent-market.ts`). `Store` 가 이 포트를 함께 든다.
 *
 * ⚠ **전역 표다.** 읽기(`getMarketListing` · `listMarketListings` · `getMarketVersion`)와 심사(`decideMarketVersion`)는 조직을 가리지 않는다. 누가 읽고
 *    심사하는지는 커널이 판정한다(서 있는 줄만 남에게 보이고, 심사는 `isReviewer`). 올리기 · 거두기 · 올린 줄의 목록은 올린 조직으로 좁힌다.
 * ⚠ 정의마다 마켓 게시본은 한 줄이다. 다시 올리면 같은 줄에 버전을 더하고 거둠을 푼다. 버전의 설정은 올릴 때의 사본이고 고치지 않으며 지우지 않는다.
 * ⚠ 줄의 이름과 설명은 서 있는 버전의 것이고, 서 있는 버전이 없으면 마지막으로 올린 버전의 것이다.
 */
export interface AgentMarketStore
{
    /**
     * 사람이 한 버전을 올린다. 처음이면 줄을 세우고, 그 버전이 없으면 심사 중으로 더하고 거절된 버전이면 심사 중으로 되돌리며, 줄의 마지막 버전 · 갈래를 바꾸고 거둠을 푼다.
     * 그 조직의 정의가 아니거나 그 정의의 줄을 다른 사람이 올렸으면 `undefined` 다(올린 사람은 바꾸지 않는다). 누가 올릴 수 있는지(`marketPublishVerdict` · `marketAppsVerdict`)는 커널이 본다
     */
    submitMarketVersion(tenantId: string, input: NewMarketVersion): Promise<MarketListing | undefined>;
    /** 올린 조직의 줄을 거둔다. 이미 거둔 줄은 그대로 돌려준다. 다른 조직의 줄이나 운영의 줄이면 `undefined` */
    withdrawMarketListing(tenantId: string, id: string, now: string): Promise<MarketListing | undefined>;
    /** 그 조직에서 그 사람이 올린 줄을 모두 거둔다(조직에서 빠진 사람). 거둔 수를 돌려준다 */
    withdrawMarketListingsBy(tenantId: string, publishedBy: string, now: string): Promise<number>;
    /** 그 조직이 올린 줄. 처음 올린 차례다 */
    listTenantMarketListings(tenantId: string, filter?: { readonly agentId?: string; readonly publishedBy?: string }): Promise<ReadonlyArray<MarketListing>>;
    getMarketListing(id: string): Promise<MarketListing | undefined>;
    /** 모든 조직의 줄. 처음 올린 차례다 */
    listMarketListings(filter?: MarketListingFilter): Promise<ReadonlyArray<MarketListing>>;
    getMarketVersion(listingId: string, version: number): Promise<MarketListingVersion | undefined>;
    /**
     * 심사한다. 그 버전이 심사 중이 아니면 `not-in-review`, 없으면 `undefined` 다. 통과시킨 버전이 서 있는 버전보다 새것이면 그 버전이 선다.
     */
    decideMarketVersion(listingId: string, version: number, decision: MarketDecision): Promise<MarketListing | "not-in-review" | undefined>;
    /** 운영의 게시본을 맞춘다. 열쇠의 줄이 없으면 버전 1 로 세우고, 마지막 버전의 설정과 다르면 다음 버전을 더한다. 운영의 버전은 심사 없이 선다. 거둔 줄이면 다시 세운다 */
    syncOperatorListing(input: OperatorMarketListing): Promise<MarketListing>;
    /** 운영의 게시본 가운데 열쇠가 `keep` 에 없는 줄을 거둔다(코드에서 지운 정의). 이미 고용한 에이전트는 그 버전으로 돈다. 거둔 수를 돌려준다 */
    withdrawOperatorListings(keep: ReadonlyArray<string>, now: string): Promise<number>;
}
