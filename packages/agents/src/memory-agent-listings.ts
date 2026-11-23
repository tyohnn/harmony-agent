import type { AgentListing, AgentListingVersion } from "./agent-listing";
import { ofTenant, type LedgerState } from "./ledger";
import { approvedMarketVersion } from "./memory-agent-market";
import type { AgentListingStore } from "./store-agent-listings";
import type { AgentInstance } from "./store-deployments";

const copyVersion = (version: AgentListingVersion): AgentListingVersion => structuredClone(version);

/**
 * 고용한 에이전트가 가리킬 것이 있는가. 정의 · 조직 공유 게시본 · 마켓 게시본 가운데 하나만 가리킨다(`agent_instance_source_check`). 정의와 조직 공유 게시본은
 * 그 테넌트의 것이어야 하고 게시본이면 그 버전이 있어야 한다. 마켓 게시본은 조직을 가리지 않고 그 버전이 심사를 통과했어야 한다(2026-11-23)
 */
export const sourceOk = (state: LedgerState, tenantId: string, instance: Pick<AgentInstance, "agentId" | "listingId" | "marketListingId" | "agentVersion">): boolean =>
{
    if (instance.marketListingId !== undefined)
    {
        return instance.agentId === undefined && instance.listingId === undefined && approvedMarketVersion(state, instance.marketListingId, instance.agentVersion);
    }

    if (instance.listingId !== undefined)
    {
        return instance.agentId === undefined && ofTenant(state.agentListings, tenantId, instance.listingId) !== undefined
            && (state.agentListingVersions[instance.listingId] ?? []).some((row) => row.version === instance.agentVersion);
    }

    return instance.agentId !== undefined && ofTenant(state.agents, tenantId, instance.agentId) !== undefined;
};

/**
 * 메모리 DB 의 에이전트 게시본(2026-11-23). Postgres 의 유일 색인(`agent_listing_source`)처럼 정의 · 범위마다 한 줄을 두고, 다시 게시하면 그 줄에 버전을 더한다.
 * ⚠ 메모리 DB 에는 정의를 지우는 연산이 없어 「정의가 지워지면 거둠으로 남긴다」(Postgres 의 `agent_listing_withdraw_on_agent_delete`)는 여기 없다.
 */
export const memoryAgentListings = (state: LedgerState, save: () => void): AgentListingStore =>
{
    const rows = (tenantId: string): ReadonlyArray<AgentListing> => Object.values(state.agentListings).filter((row) => row.tenantId === tenantId);

    return {
        publishAgentListing: async (tenantId, input) =>
        {
            if (ofTenant(state.agents, tenantId, input.agentId) === undefined)
            {
                return undefined;
            }

            const found = rows(tenantId).find((row) => row.agentId === input.agentId && row.scope === input.scope);
            const id = found?.id ?? input.id;
            const versions = state.agentListingVersions[id] ?? [];

            if (!versions.some((row) => row.version === input.version))
            {
                state.agentListingVersions[id] = [...versions, { listingId: id, version: input.version, config: structuredClone(input.config), publishedAt: input.now }].sort((left, right) => left.version - right.version);
            }

            const latest = Math.max(input.version, found?.version ?? 0);
            const latestConfig = state.agentListingVersions[id]?.find((row) => row.version === latest)?.config ?? input.config;
            const { description: _old, ...base } = found ?? { id, tenantId, agentId: input.agentId, scope: input.scope, publishedAt: input.now };
            const next: AgentListing = {
                ...base,
                publishedBy: input.publishedBy,
                status: "published",
                version: latest,
                name: latestConfig.name,
                ...(latestConfig.description === undefined ? {} : { description: latestConfig.description }),
                statusChangedAt: input.now,
            };

            state.agentListings[id] = next;
            save();

            return { ...next };
        },
        withdrawAgentListing: async (tenantId, id, now) =>
        {
            const found = ofTenant(state.agentListings, tenantId, id);

            if (found === undefined)
            {
                return undefined;
            }

            const next: AgentListing = found.status === "withdrawn" ? found : { ...found, status: "withdrawn", statusChangedAt: now };

            if (next !== found)
            {
                state.agentListings[id] = next;
                save();
            }

            return { ...next };
        },
        withdrawAgentListingsBy: async (tenantId, publishedBy, now) =>
        {
            const doomed = rows(tenantId).filter((row) => row.publishedBy === publishedBy && row.status !== "withdrawn");

            for (const row of doomed)
            {
                state.agentListings[row.id] = { ...row, status: "withdrawn", statusChangedAt: now };
            }

            if (doomed.length > 0)
            {
                save();
            }

            return doomed.length;
        },
        getAgentListing: async (tenantId, id) =>
        {
            const found = ofTenant(state.agentListings, tenantId, id);

            return found === undefined ? undefined : { ...found };
        },
        listAgentListings: async (tenantId, filter = {}) =>
            rows(tenantId)
                .filter((row) => (filter.status === undefined || row.status === filter.status) && (filter.agentId === undefined || row.agentId === filter.agentId) && (filter.publishedBy === undefined || row.publishedBy === filter.publishedBy))
                .sort((left, right) => left.publishedAt.localeCompare(right.publishedAt))
                .map((row) => ({ ...row })),
        getAgentListingVersion: async (tenantId, listingId, version) =>
        {
            const found = ofTenant(state.agentListings, tenantId, listingId) === undefined ? undefined : state.agentListingVersions[listingId]?.find((row) => row.version === version);

            return found === undefined ? undefined : copyVersion(found);
        },
    };
};
