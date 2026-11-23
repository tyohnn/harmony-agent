import { canUseAgent } from "./agent-owner";
import type { Agent, AgentConfig } from "./definition";
import { isManaged } from "./harmony";
import type { Principal } from "./identity";

/**
 * 에이전트의 게시본(2026-11-23, `docs/decisions/2026-11-23-에이전트는-게시본으로-조직에-공유하고-그대로-고용한다.md`).
 *
 * ⚠ **게시본은 내 정의의 한 버전을 복사해 고정한 것이다.** 주인이 원본을 고쳐도 게시본의 버전은 바뀌지 않고, 주인이 「새 버전 공유」를 눌러야 새 버전이 선다.
 * ⚠ **같은 조직의 다른 사람은 게시본을 사본 없이 그대로 고용한다.** 고용한 에이전트는 게시본 번호와 그 버전을 가리키고(`listingId` · `agentVersion`),
 *    받은 사람의 「내 에이전트」에는 정의가 서지 않으며 받은 사람은 정의를 고치지 못한다. 고용한 에이전트의 주인은 받은 사람이다(`ownsInstance` 그대로).
 * ⚠ 게시를 거두면 새로 고용하지 못하지만 이미 고용한 에이전트는 그 버전으로 계속 돈다. 그래서 거둔 게시본의 버전도 지우지 않는다.
 * ⚠ 범위 · 상태의 이름은 마이그레이션의 검사 제약(`20261122000000_agent_listing.sql` 의 `agent_listing_scope_check` · `agent_listing_status_check`)과 짝이다.
 *    `market` · `in_review` · `rejected` 는 쓰지 않는다. 마켓플레이스는 전역 표를 따로 둔다(`agent-market.ts`).
 */
export type AgentListingScope = "org" | "market";

/** 범위의 이름. `agent_listing_scope_check` 와 짝이고 `postgres-agent-listing.test.ts` 가 견준다 */
export const AGENT_LISTING_SCOPES: ReadonlyArray<AgentListingScope> = ["org", "market"];

export type AgentListingStatus = "published" | "withdrawn" | "in_review" | "rejected";

/** 상태의 이름. `agent_listing_status_check` 와 짝이고 `postgres-agent-listing.test.ts` 가 견준다 */
export const AGENT_LISTING_STATUSES: ReadonlyArray<AgentListingStatus> = ["published", "withdrawn", "in_review", "rejected"];

export interface AgentListing
{
    readonly id: string;
    readonly tenantId: string;
    /** 원본 정의. 정의가 지워지면 비고 게시본은 거둠으로 남는다 */
    readonly agentId?: string;
    readonly publishedBy: string;
    readonly scope: AgentListingScope;
    readonly status: AgentListingStatus;
    /** 마지막으로 게시한 버전. 원본 정의의 버전 번호 그대로다 */
    readonly version: number;
    /** 마지막으로 게시한 버전의 이름과 설명 */
    readonly name: string;
    readonly description?: string;
    /** 처음 게시한 때 */
    readonly publishedAt: string;
    readonly statusChangedAt: string;
}

/** 게시본의 한 버전. 게시할 때의 설정을 복사해 둔다. 고치지 않고 지우지 않는다 */
export interface AgentListingVersion
{
    readonly listingId: string;
    readonly version: number;
    readonly config: AgentConfig;
    readonly publishedAt: string;
}

/**
 * 내 정의를 지금 게시할 수 있는가. 남의 정의 · 하모니는 없는 것(`missing`)이고, 보관한 정의는 `archived`, 지금 버전이 이미 게시 중이면 `current` 다.
 * 처음이면 `publish`, 게시본이 있는데 원본이 더 새것이거나 거둔 게시본을 다시 걸면 `republish` 다.
 */
export const publishVerdict = (
    principal: Principal,
    agent: Pick<Agent, "createdBy" | "archived" | "version" | "config"> | undefined,
    listing: Pick<AgentListing, "status" | "version"> | undefined,
): "publish" | "republish" | "current" | "missing" | "archived" =>
{
    if (agent === undefined || principal.kind !== "person" || !canUseAgent(principal, agent) || isManaged(agent.config))
    {
        return "missing";
    }

    if (agent.archived)
    {
        return "archived";
    }

    if (listing === undefined)
    {
        return "publish";
    }

    return listing.status === "published" && listing.version >= agent.version ? "current" : "republish";
};

/** 원본이 게시본보다 새것인가. 정의 상세의 「새 버전 공유」가 이것으로 선다 */
export const hasUnsharedVersion = (agent: Pick<Agent, "version">, listing: Pick<AgentListing, "status" | "version">): boolean =>
    listing.status === "published" && agent.version > listing.version;

/** 그 게시본으로 새로 고용할 수 있는가. 사람만이고 조직 공유로 게시 중인 것만이다. 다른 조직의 게시본은 DB 가 없는 것으로 답한다 */
export const canHireListing = (principal: Principal, listing: Pick<AgentListing, "status" | "scope">): boolean =>
    principal.kind === "person" && principal.userId !== "" && listing.scope === "org" && listing.status === "published";

/** 고용한 에이전트(`AgentInstance`)가 가리키는 칸. 정의(`agentId`)나 게시본(`listingId`) 가운데 하나와 고정한 버전이다 */
export interface InstanceRef
{
    readonly agentId?: string;
    readonly listingId?: string;
    /** 마켓 게시본으로 고용했으면 그 게시본(2026-11-23, `agent-market.ts`) */
    readonly marketListingId?: string;
    readonly agentVersion?: number;
}

/** 고용한 에이전트가 무엇을 가리키는가. 내 정의(고정한 버전이 있을 수 있다)이거나 게시본의 한 버전이다 */
export type InstanceSource =
    | { readonly kind: "agent"; readonly agentId: string; readonly version?: number }
    | { readonly kind: "listing"; readonly listingId: string; readonly version: number }
    | { readonly kind: "market"; readonly listingId: string; readonly version: number };

export const instanceSource = (instance: InstanceRef): InstanceSource | undefined =>
{
    if (instance.marketListingId !== undefined)
    {
        return instance.agentVersion === undefined ? undefined : { kind: "market", listingId: instance.marketListingId, version: instance.agentVersion };
    }

    if (instance.listingId !== undefined)
    {
        return instance.agentVersion === undefined ? undefined : { kind: "listing", listingId: instance.listingId, version: instance.agentVersion };
    }

    if (instance.agentId === undefined)
    {
        return undefined;
    }

    return { kind: "agent", agentId: instance.agentId, ...(instance.agentVersion === undefined ? {} : { version: instance.agentVersion }) };
};

/**
 * 게시본으로 고용한 에이전트에 설 「새 버전」. 게시 중인 게시본의 버전이 그 고용한 에이전트의 버전보다 새것이면 그 번호, 아니면 `undefined` 다.
 * 거둔 게시본은 새 버전을 내밀지 않는다(이미 고용한 에이전트는 그 버전으로 돈다).
 */
export const newerListingVersion = (instance: Pick<InstanceRef, "listingId" | "agentVersion">, listing: Pick<AgentListing, "id" | "status" | "version">): number | undefined =>
    instance.listingId === listing.id && listing.status === "published" && listing.version > (instance.agentVersion ?? 0) ? listing.version : undefined;

/** 그 고용한 에이전트의 정의를 고칠 수 있는가. 게시본(조직 공유 · 마켓)으로 고용한 것은 누구도 고치지 못한다(원본의 주인은 원본을 고치고 새 버전을 게시한다) */
export const editsDefinition = (instance: Pick<InstanceRef, "listingId" | "marketListingId">): boolean => instance.listingId === undefined && instance.marketListingId === undefined;
