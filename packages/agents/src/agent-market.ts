import type { InstallationSource } from "@os-playground/apps";

import { canUseAgent } from "./agent-owner";
import type { Agent, AgentConfig } from "./definition";
import { isManaged } from "./harmony";
import type { Principal } from "./identity";

/**
 * 에이전트 마켓플레이스(2026-11-23, `docs/decisions/2026-11-23-에이전트-마켓플레이스는-심사를-거치고-스토어-앱만-쓴다.md`).
 *
 * ⚠ **마켓 게시본은 모든 조직이 읽는 전역 줄이다.** 조직 공유(`agent-listing.ts`)와 달리 조직으로 좁히지 않고, 올리기 · 거두기만 올린 조직과 사람으로 좁힌다.
 * ⚠ **버전마다 심사한다.** 올린 버전은 심사 중(`in_review`)으로 서고 심사자가 통과(`approved`)시켜야 모든 조직에 선다. 새 버전이 심사 중인 동안에는 앞서
 *    통과한 버전(`version`)이 계속 선다. 거절(`rejected`)에는 이유를 남긴다.
 * ⚠ **앱 칸은 스토어 앱만 가리킨다**(`marketAppsVerdict`). 앱 칸이 없는 정의(설치한 앱을 모두 싣는 정의)는 받는 사람의 앱이 모두 실리므로 게시하지 못한다.
 * ⚠ 받은 사람은 사본 없이 그대로 고용한다. 고용한 에이전트는 마켓 게시본과 그 버전을 가리키고(`marketListingId` · `agentVersion`) 주인은 받은 사람이다.
 * ⚠ 운영이 올린 게시본(`operator`)은 코드에 둔 정의(`operator-agents.ts`)를 서버가 뜰 때 맞춘 것이고 심사를 지나지 않는다.
 */
export type MarketReview = "in_review" | "approved" | "rejected";

/** 버전의 심사 상태. `20261123000000_agent_market.sql` 의 `agent_market_version_review_check` 와 짝이고 `postgres-agent-market.test.ts` 가 견준다 */
export const MARKET_REVIEWS: ReadonlyArray<MarketReview> = ["in_review", "approved", "rejected"];

export type MarketCategory = "engineering" | "docs" | "operations" | "research";

/** 갈래. `agent_market_listing_categories_check` 와 짝이다. 탐색 화면의 칩(`apps/shell/src/lib/agentExplore.ts`)이 이 차례로 선다 */
export const MARKET_CATEGORIES: ReadonlyArray<MarketCategory> = ["engineering", "docs", "operations", "research"];

/** 올린 쪽. 사람이면 그 조직 · 사람 · 원본 정의(지워지면 빈다), 운영이면 코드의 열쇠다 */
export type MarketPublisher =
    | { readonly kind: "person"; readonly tenantId: string; readonly userId: string; readonly agentId?: string }
    | { readonly kind: "operator"; readonly key: string };

export interface MarketListing
{
    readonly id: string;
    readonly publisher: MarketPublisher;
    readonly categories: ReadonlyArray<MarketCategory>;
    /** 심사를 통과해 서 있는 버전. 아직 통과한 버전이 없으면 없다 */
    readonly version?: number;
    /** 마지막으로 올린 버전과 그 심사 */
    readonly latestVersion: number;
    readonly latestReview: MarketReview;
    /** 마지막으로 올린 버전을 거절한 이유 */
    readonly rejectReason?: string;
    /** 서 있는 버전의 이름과 설명. 서 있는 버전이 없으면 마지막으로 올린 버전의 것이다 */
    readonly name: string;
    readonly description?: string;
    readonly withdrawn: boolean;
    /** 처음 올린 때 */
    readonly publishedAt: string;
    readonly updatedAt: string;
}

/** 마켓 게시본의 한 버전. 올릴 때의 설정을 복사해 고정한다. 설정은 고치지 않고 지우지 않는다 */
export interface MarketListingVersion
{
    readonly listingId: string;
    readonly version: number;
    readonly config: AgentConfig;
    readonly review: MarketReview;
    readonly rejectReason?: string;
    readonly submittedAt: string;
    readonly reviewedAt?: string;
    readonly reviewedBy?: string;
}

/** 모든 조직의 탐색에 서는가. 거두지 않았고 심사를 통과한 버전이 있어야 한다 */
export const standsInMarket = (listing: Pick<MarketListing, "withdrawn" | "version">): boolean => !listing.withdrawn && listing.version !== undefined;

/** 심사를 기다리는 버전. 마지막으로 올린 버전이 서 있는 버전보다 새것이고 심사 중이면 그 번호다 */
export const pendingMarketVersion = (listing: Pick<MarketListing, "version" | "latestVersion" | "latestReview">): number | undefined =>
    listing.latestReview === "in_review" && listing.latestVersion > (listing.version ?? 0) ? listing.latestVersion : undefined;

/**
 * 주인이 보는 마켓의 상태. 거둠이 먼저이고, 서 있으면 게시, 아니면 마지막 버전의 심사(심사 중 · 거절)다.
 * 서 있는 게시본의 새 버전이 심사 중이거나 거절됐는지는 `pendingMarketVersion` · `rejectReason` 으로 따로 본다.
 */
export const marketStanding = (listing: Pick<MarketListing, "withdrawn" | "version" | "latestReview">): "published" | "in_review" | "rejected" | "withdrawn" =>
{
    if (listing.withdrawn)
    {
        return "withdrawn";
    }

    if (listing.version !== undefined)
    {
        return "published";
    }

    return listing.latestReview === "rejected" ? "rejected" : "in_review";
};

/**
 * 내 정의를 마켓에 지금 올릴 수 있는가. 남의 정의 · 하모니는 없는 것(`missing`), 보관한 정의는 `archived` 다. 처음이면 `publish`,
 * 거둔 게시본을 다시 걸거나 원본이 더 새것이면 `republish`, 지금 버전을 이미 올렸으면(심사 중 · 통과 · 거절) `current` 다.
 */
export const marketPublishVerdict = (
    principal: Principal,
    agent: Pick<Agent, "createdBy" | "archived" | "version" | "config"> | undefined,
    listing: Pick<MarketListing, "withdrawn" | "latestVersion"> | undefined,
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

    return listing.withdrawn || hasUnmarketedVersion(agent, listing) ? "republish" : "current";
};

/** 원본이 마켓에 마지막으로 올린 버전보다 새것인가. 정의 상세의 「새 버전을 마켓플레이스에 게시하기」가 이것으로 선다. 내린 게시본은 「게시하기」라 아니다 */
export const hasUnmarketedVersion = (agent: Pick<Agent, "version">, listing: Pick<MarketListing, "withdrawn" | "latestVersion">): boolean =>
    !listing.withdrawn && agent.version > listing.latestVersion;

/** 마켓에 실을 수 없는 앱 하나와 그 출처. 조직 앱 · 업로드한 플러그인 · 커스텀 커넥터 · 게시 전 버전 · 추가하지 않은 앱이다 */
export interface UnlistedApp
{
    readonly id: string;
    readonly kind: "org" | "upload" | "custom" | "unlisted" | "missing";
}

export type MarketAppsVerdict =
    | { readonly ok: true }
    | { readonly ok: false; readonly reason: "apps-unset" }
    | { readonly ok: false; readonly reason: "not-store"; readonly apps: ReadonlyArray<UnlistedApp> };

/** 출처의 종류만 본다 */
export type SourceKind = { readonly kind: InstallationSource["kind"] } | undefined;

const unlistedKind = (source: SourceKind): UnlistedApp["kind"] | undefined =>
{
    switch (source?.kind)
    {
        case "listing":
        case "connector":
            return undefined;
        case "org":
            return "org";
        case "upload":
            return "upload";
        case "version":
            return "unlisted";
        default:
            return "custom";
    }
};

/**
 * 마켓 게시본의 앱 칸이 스토어 앱만 가리키는가. 판정은 올리는 사람이 그 앱을 추가한 줄의 출처로 한다(`installed`: 앱 번호 → 출처, 추가하지 않은 앱은 없다).
 * 스토어의 앱(`listing`)과 스토어의 커넥터(`connector`)만 다른 조직에서도 같은 번호로 추가할 수 있다.
 *
 * ⚠ 앱 칸이 없는 정의는 `apps-unset` 이다. 받는 사람이 추가한 앱이 모두 실려 게시한 사람이 고른 적 없는 앱과 연결로 돌기 때문이다. 빈 앱 칸(`[]`)은 앱 없이 도는 정의라 받는다.
 */
export const marketAppsVerdict = (config: Pick<AgentConfig, "apps">, installed: ReadonlyMap<string, SourceKind>): MarketAppsVerdict =>
{
    if (config.apps === undefined)
    {
        return { ok: false, reason: "apps-unset" };
    }

    const apps = config.apps.flatMap((id): ReadonlyArray<UnlistedApp> =>
    {
        if (!installed.has(id))
        {
            return [{ id, kind: "missing" }];
        }

        const kind = unlistedKind(installed.get(id));

        return kind === undefined ? [] : [{ id, kind }];
    });

    return apps.length === 0 ? { ok: true } : { ok: false, reason: "not-store", apps };
};

/** 그 마켓 게시본으로 새로 고용할 수 있는가. 사람이고 모든 조직에 서 있는 것만이다(조직을 가리지 않는다) */
export const canHireMarketListing = (principal: Principal, listing: Pick<MarketListing, "withdrawn" | "version">): boolean =>
    principal.kind === "person" && principal.userId !== "" && standsInMarket(listing);

/**
 * 마켓 게시본으로 고용한 에이전트에 설 「새 버전」. 서 있는 버전이 그 고용한 에이전트의 버전보다 새것이면 그 번호다.
 * 심사 중이거나 거절한 버전은 내밀지 않고, 거둔 게시본도 내밀지 않는다(이미 고용한 에이전트는 그 버전으로 돈다).
 */
export const newerMarketVersion = (instance: { readonly marketListingId?: string; readonly agentVersion?: number }, listing: Pick<MarketListing, "id" | "withdrawn" | "version">): number | undefined =>
    instance.marketListingId === listing.id && standsInMarket(listing) && (listing.version ?? 0) > (instance.agentVersion ?? 0) ? listing.version : undefined;

/** 거절의 이유. 앞뒤 빈칸을 걷고 비면 `undefined` 다(심사자는 이유 없이 거절하지 못한다) */
export const rejectReasonOf = (reason: string | undefined): string | undefined =>
{
    const trimmed = reason?.trim() ?? "";

    return trimmed === "" ? undefined : trimmed.slice(0, 1000);
};

/** 갈래만 남긴다. 모르는 이름과 겹친 이름은 버리고 `MARKET_CATEGORIES` 의 차례로 둔다 */
export const marketCategoriesOf = (input: ReadonlyArray<string>): ReadonlyArray<MarketCategory> =>
    MARKET_CATEGORIES.filter((category) => input.includes(category));
