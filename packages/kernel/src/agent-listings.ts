import { randomUUID } from "node:crypto";

import { canHireListing, canUseAgent, newerListingVersion, ownsInstance, publishVerdict, type AgentConfig, type AgentInstance, type AgentListing } from "@os-playground/agents";

import { hiredMarket } from "./agent-market";
import type { KernelConfig } from "./config";
import { hirerOf, seatInstance, type DeploymentSpec } from "./instances";
import { myInstallations } from "./installations";

/**
 * 에이전트의 조직 공유(2026-11-23, `docs/decisions/2026-11-23-에이전트는-게시본으로-조직에-공유하고-그대로-고용한다.md`). 판정은 도메인의 `agent-listing.ts` 다.
 *
 * ⚠ **게시는 정의의 주인만 하고, 게시본은 그 버전의 설정을 복사해 고정한다.** 원본을 고쳐도 게시본은 그대로이고 「새 버전 공유」가 새 버전을 더한다.
 * ⚠ **같은 조직의 사람은 게시 중인 게시본을 사본 없이 그대로 고용한다**(`hireListing`). 고용한 에이전트는 게시본과 그 버전을 가리키고 주인은 받은 사람이다.
 *    받은 사람의 「내 에이전트」에는 정의가 서지 않고 받은 사람은 정의를 고치지 못한다(원본의 번호를 알아도 `canUseAgent` 가 막는다).
 * ⚠ 새 버전은 받은 사람이 「업데이트」해야 옮겨 간다(`updateHiredInstance`). 이미 열린 세션은 연 때의 버전 그대로다.
 * ⚠ 게시를 거두면 새로 고용하지 못하지만 이미 고용한 에이전트는 그 버전으로 돈다. 조직에서 빠진 사람의 게시본도 거둔다(`organizations.ts` 의 `changeMember`).
 * ⚠ 다른 조직의 게시본은 DB 가 없는 것으로 답한다. 거둔 남의 게시본도 없는 것이다(창구는 404).
 */
export type PublishOutcome = AgentListing | "missing" | "archived" | "current";

const personOf = (config: KernelConfig): string | undefined => hirerOf(config);

/** 내 정의의 조직 공유 게시본. 없으면 `undefined` 다 */
export const agentListingOf = async (agentId: string, config: KernelConfig): Promise<AgentListing | undefined> =>
{
    const agent = await config.store.getAgent(config.tenantId, agentId);

    if (agent === undefined || personOf(config) === undefined || !canUseAgent(config.principal, agent))
    {
        return undefined;
    }

    return (await config.store.listAgentListings(config.tenantId, { agentId, publishedBy: personOf(config) })).find((row) => row.scope === "org");
};

/**
 * 내 정의의 지금 버전을 조직에 공유한다(처음이면 「조직에 공유」, 있으면 「새 버전 공유」). 남의 정의 · 하모니 · 없는 정의는 `missing`, 보관한 정의는 `archived`,
 * 지금 버전이 이미 게시 중이면 `current` 다.
 */
export const publishAgent = async (agentId: string, config: KernelConfig, now: Date = new Date()): Promise<PublishOutcome> =>
{
    const publisher = personOf(config);

    // ⚠ 사람 없이는 게시하지 않는다. 게시본은 게시한 사람이 있어야 거두고 조직에서 빠질 때 내려간다
    if (publisher === undefined)
    {
        return "missing";
    }

    const agent = await config.store.getAgent(config.tenantId, agentId);
    const verdict = publishVerdict(config.principal, agent, agent === undefined ? undefined : await agentListingOf(agentId, config));

    if (verdict !== "publish" && verdict !== "republish")
    {
        return verdict;
    }

    if (agent === undefined)
    {
        return "missing";
    }

    const listing = await config.store.publishAgentListing(config.tenantId, { id: randomUUID(), agentId, scope: "org", publishedBy: publisher, version: agent.version, config: agent.config, now: now.toISOString() });

    return listing ?? "missing";
};

/** 내 게시본을 거둔다. 남의 게시본이나 없는 게시본은 `undefined` 다 */
export const withdrawAgentListing = async (listingId: string, config: KernelConfig, now: Date = new Date()): Promise<AgentListing | undefined> =>
{
    const listing = await config.store.getAgentListing(config.tenantId, listingId);

    return listing === undefined || listing.publishedBy !== personOf(config) ? undefined : config.store.withdrawAgentListing(config.tenantId, listingId, now.toISOString());
};

/** 우리 조직의 게시본 한 줄. 부른 사람이 올린 것인지를 단다 */
export type OrgListing = AgentListing & { readonly mine: boolean };

/** 탐색의 「우리 조직」. 같은 조직의 게시 중인 조직 공유 게시본이고, 내가 올린 것도 선다(`mine`) */
export const orgListings = async (config: KernelConfig): Promise<ReadonlyArray<OrgListing>> =>
{
    const person = personOf(config);

    if (person === undefined)
    {
        return [];
    }

    return (await config.store.listAgentListings(config.tenantId, { status: "published" }))
        .filter((row) => row.scope === "org")
        .map((row) => ({ ...row, mine: row.publishedBy === person }));
};

export interface ListingApp
{
    readonly id: string;
    readonly name: string;
    /** 부른 사람이 추가한 앱인가. 추가하지 않은 앱은 턴에 실리지 않는다 */
    readonly added: boolean;
}

export interface ListingView
{
    readonly listing: AgentListing;
    /** 게시한 버전의 설정 */
    readonly config: AgentConfig;
    /** 내가 올린 게시본인가 */
    readonly mine: boolean;
    /** 이 에이전트가 쓰는 앱과 내가 추가했는지. 앱 칸이 없는 정의는 빈 목록이다 */
    readonly apps: ReadonlyArray<ListingApp>;
}

/**
 * 고용 화면이 볼 게시본. 게시 중인 조직 공유 게시본만 보이고, 거둔 것은 올린 사람에게만 보인다. 없으면 `undefined` 다(창구는 404).
 * 앱 이름은 부른 사람이 추가한 줄에서, 없으면 올린 사람이 추가한 줄에서 읽는다(올린 사람의 다른 앱은 싣지 않는다).
 */
export const listingView = async (listingId: string, config: KernelConfig): Promise<ListingView | undefined> =>
{
    const person = personOf(config);
    const listing = await config.store.getAgentListing(config.tenantId, listingId);

    if (person === undefined || listing === undefined || listing.scope !== "org" || (listing.status !== "published" && listing.publishedBy !== person))
    {
        return undefined;
    }

    const version = await config.store.getAgentListingVersion(config.tenantId, listingId, listing.version);

    if (version === undefined)
    {
        return undefined;
    }

    const mine = new Map((await myInstallations(config)).map((row) => [row.manifest.id, row.manifest.name]));
    const apps = await Promise.all((version.config.apps ?? []).map(async (id): Promise<ListingApp> =>
    {
        const added = mine.get(id);

        if (added !== undefined)
        {
            return { id, name: added, added: true };
        }

        const theirs = await config.store.getAppInstallation(config.tenantId, listing.publishedBy, id);

        return { id, name: theirs?.manifest.name ?? id, added: false };
    }));

    return { listing, config: version.config, mine: listing.publishedBy === person, apps };
};

/**
 * 게시본으로 고용한다. 사본 없이 게시본의 마지막 버전을 가리키고 고용한 사람이 주인이다. 게시 중이 아니거나 다른 조직의 것이거나 사람 없이 부르면 `undefined` 다.
 * 고정 버전은 받지 않는다(늘 게시 중인 마지막 버전이다).
 */
export const hireListing = async (listingId: string, spec: Omit<DeploymentSpec, "agentVersion">, config: KernelConfig, now: Date = new Date()): Promise<AgentInstance | undefined> =>
{
    const listing = await config.store.getAgentListing(config.tenantId, listingId);

    if (listing === undefined || !canHireListing(config.principal, listing))
    {
        return undefined;
    }

    return seatInstance({ listingId, agentVersion: listing.version }, listing.name, spec, config, now);
};

export interface HiredListing
{
    readonly listing: AgentListing;
    /** 고용한 에이전트가 지금 도는 버전 */
    readonly version: number;
    /** 「새 버전」. 게시 중인 게시본의 버전이 더 새것이면 그 번호다 */
    readonly newer?: number;
}

/** 게시본으로 고용한 에이전트의 게시본과 새 버전. 내 것이 아니거나 게시본으로 고용하지 않았으면 `undefined` 다 */
export const hiredListing = async (instance: AgentInstance, config: KernelConfig): Promise<HiredListing | undefined> =>
{
    if (instance.listingId === undefined || instance.agentVersion === undefined || !ownsInstance(config.principal, instance))
    {
        return undefined;
    }

    const listing = await config.store.getAgentListing(config.tenantId, instance.listingId);
    const newer = listing === undefined ? undefined : newerListingVersion(instance, listing);

    return listing === undefined ? undefined : { listing, version: instance.agentVersion, ...(newer === undefined ? {} : { newer }) };
};

/**
 * 「업데이트」. 게시본으로 고용한 내 에이전트를 게시 중인 마지막 버전으로 옮긴다. 마켓 게시본이면 심사를 통과해 서 있는 버전으로 옮긴다(2026-11-23). 보관한 고용한 에이전트는 `archived`(바꾸지 못한다), 이미 마지막이면
 * `current`, 남의 것이거나 게시본으로 고용하지 않았으면 `undefined` 다. 이미 열린 세션은 연 때의 버전 그대로다.
 */
export const updateHiredInstance = async (instanceId: string, config: KernelConfig, now: Date = new Date()): Promise<AgentInstance | "current" | "archived" | undefined> =>
{
    const instance = await config.store.getAgentInstance(config.tenantId, instanceId);
    const hired = instance === undefined ? undefined : (await hiredListing(instance, config)) ?? (await hiredMarket(instance, config));

    if (instance === undefined || hired === undefined)
    {
        return undefined;
    }

    if (instance.status === "archived")
    {
        return "archived";
    }

    if (hired.newer === undefined)
    {
        return "current";
    }

    return config.store.updateAgentInstance(config.tenantId, instanceId, { agentVersion: hired.newer }, now.toISOString());
};
