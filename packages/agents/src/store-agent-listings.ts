import type { AgentListing, AgentListingScope, AgentListingStatus, AgentListingVersion } from "./agent-listing";
import type { AgentConfig } from "./definition";

/** 게시할 때 받는 칸. 원본 정의의 한 버전과 그 설정의 사본이다 */
export interface NewAgentListing
{
    /** 처음 게시할 때 쓸 번호. 그 정의 · 범위의 게시본이 이미 있으면 그 줄을 다시 쓰고 이 번호는 버린다 */
    readonly id: string;
    readonly agentId: string;
    readonly scope: AgentListingScope;
    readonly publishedBy: string;
    readonly version: number;
    readonly config: AgentConfig;
    readonly now: string;
}

export interface AgentListingFilter
{
    readonly status?: AgentListingStatus;
    readonly agentId?: string;
    readonly publishedBy?: string;
}

/**
 * Store 포트 가운데 에이전트의 게시본(2026-11-23, `agent-listing.ts`). `Store` 가 이 포트를 함께 든다.
 *
 * ⚠ 모든 연산이 조직으로 좁힌다. 다른 조직의 게시본은 없는 것으로 답한다(마켓플레이스의 전역 읽기는 다음 PR 이다).
 * ⚠ 정의 · 범위마다 게시본은 한 줄이다. 다시 게시하면 같은 줄에 버전을 더하고 게시 중으로 되돌린다. 그래서 거뒀다가 다시 걸어도 이미 고용한 에이전트가 같은 게시본을 가리킨다.
 * ⚠ 버전의 설정은 게시할 때의 사본이고 고치지 않는다. 거둬도 지우지 않는다.
 */
export interface AgentListingStore
{
    /**
     * 게시한다. 처음이면 줄을 세우고, 있으면 그 버전을 더하고(이미 있는 버전이면 두고) 마지막 버전 · 이름 · 상태를 바꾼다.
     * 그 조직의 정의가 아니면 `undefined` 다. 누가 게시할 수 있는지는 커널이 본다(`publishVerdict`)
     */
    publishAgentListing(tenantId: string, input: NewAgentListing): Promise<AgentListing | undefined>;
    /** 거둔다. 이미 거둔 줄은 그대로 돌려준다. 없으면 `undefined` */
    withdrawAgentListing(tenantId: string, id: string, now: string): Promise<AgentListing | undefined>;
    /** 그 사람이 게시한 줄을 모두 거둔다(조직에서 빠진 사람). 거둔 수를 돌려준다 */
    withdrawAgentListingsBy(tenantId: string, publishedBy: string, now: string): Promise<number>;
    getAgentListing(tenantId: string, id: string): Promise<AgentListing | undefined>;
    /** 처음 게시한 차례다 */
    listAgentListings(tenantId: string, filter?: AgentListingFilter): Promise<ReadonlyArray<AgentListing>>;
    getAgentListingVersion(tenantId: string, listingId: string, version: number): Promise<AgentListingVersion | undefined>;
}
