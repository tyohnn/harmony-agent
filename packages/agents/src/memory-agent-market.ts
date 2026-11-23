import type { MarketListing, MarketListingVersion } from "./agent-market";
import { ofTenant, type LedgerState } from "./ledger";
import type { AgentMarketStore } from "./store-agent-market";

/** 메모리 DB 가 두는 마켓 게시본 한 줄. 이름 · 설명 · 마지막 버전의 심사는 버전에서 읽는다(Postgres 의 `agent_market_listing` 과 같은 칸) */
export type StoredMarketListing = Omit<MarketListing, "latestReview" | "rejectReason" | "name" | "description">;

/** 마켓 게시본의 그 버전이 있고 심사를 통과했는가. 고용과 「업데이트」가 이것으로 본다(Postgres 의 `agent_instance_market_fkey` 와 질의의 조건) */
export const approvedMarketVersion = (state: LedgerState, listingId: string, version: number | undefined): boolean =>
    state.marketListings[listingId] !== undefined && (state.marketVersions[listingId] ?? []).some((row) => row.version === version && row.review === "approved");

const versionOf = (state: LedgerState, listingId: string, version: number | undefined): MarketListingVersion | undefined =>
    version === undefined ? undefined : state.marketVersions[listingId]?.find((row) => row.version === version);

/** 줄에 버전에서 읽는 칸을 채운다 */
const filled = (state: LedgerState, row: StoredMarketListing): MarketListing =>
{
    const latest = versionOf(state, row.id, row.latestVersion);
    const shown = versionOf(state, row.id, row.version) ?? latest;
    const description = shown?.config.description;

    return {
        ...structuredClone(row),
        latestReview: latest?.review ?? "in_review",
        ...(latest?.rejectReason === undefined ? {} : { rejectReason: latest.rejectReason }),
        name: shown?.config.name ?? "",
        ...(description === undefined ? {} : { description }),
    };
};

const sameConfig = (left: unknown, right: unknown): boolean => JSON.stringify(left) === JSON.stringify(right);

/**
 * 메모리 DB 의 에이전트 마켓플레이스(2026-11-23). Postgres 의 유일 색인처럼 정의마다 · 운영의 열쇠마다 한 줄을 둔다.
 * ⚠ 메모리 DB 에는 정의를 지우는 연산이 없어 「원본이 지워지면 거둠으로 남긴다」(Postgres 의 `agent_market_withdraw_on_agent_delete`)는 여기 없다.
 */
export const memoryAgentMarket = (state: LedgerState, save: () => void): AgentMarketStore =>
{
    const all = (): ReadonlyArray<StoredMarketListing> => Object.values(state.marketListings).sort((left, right) => left.publishedAt.localeCompare(right.publishedAt));
    const ofOrg = (row: StoredMarketListing, tenantId: string): boolean => row.publisher.kind === "person" && row.publisher.tenantId === tenantId;
    const put = (row: StoredMarketListing): MarketListing =>
    {
        state.marketListings[row.id] = row;
        save();

        return filled(state, row);
    };
    const addVersion = (row: MarketListingVersion): void =>
    {
        state.marketVersions[row.listingId] = [...(state.marketVersions[row.listingId] ?? []), structuredClone(row)].sort((left, right) => left.version - right.version);
    };

    return {
        submitMarketVersion: async (tenantId, input) =>
        {
            if (ofTenant(state.agents, tenantId, input.agentId) === undefined)
            {
                return undefined;
            }

            const found = all().find((row) => ofOrg(row, tenantId) && row.publisher.kind === "person" && row.publisher.agentId === input.agentId);

            // ⚠ 같은 정의의 줄을 다른 사람이 올렸으면 받지 않는다(올린 사람을 덮어쓰지 않는다)
            if (found !== undefined && found.publisher.kind === "person" && found.publisher.userId !== input.publishedBy)
            {
                return undefined;
            }

            const id = found?.id ?? input.id;

            const existing = versionOf(state, id, input.version);

            if (existing === undefined)
            {
                addVersion({ listingId: id, version: input.version, config: input.config, review: "in_review", submittedAt: input.now });
            }
            else if (existing.review === "rejected")
            {
                // ⚠ 거절된 버전을 다시 올리면 심사 중으로 되돌린다(이유 · 심사한 때는 걷는다)
                const { rejectReason: _reason, reviewedAt: _at, reviewedBy: _by, ...kept } = existing;

                state.marketVersions[id] = (state.marketVersions[id] ?? []).map((row) => (row.version === input.version ? { ...kept, review: "in_review", submittedAt: input.now } : row));
            }

            const { withdrawn: _gone, ...rest } = found ?? { id, publisher: { kind: "person", tenantId, userId: input.publishedBy, agentId: input.agentId }, latestVersion: input.version, publishedAt: input.now, withdrawn: false };

            return put({
                ...rest,
                publisher: { kind: "person", tenantId, userId: input.publishedBy, agentId: input.agentId },
                categories: [...input.categories],
                latestVersion: Math.max(input.version, found?.latestVersion ?? 0),
                withdrawn: false,
                updatedAt: input.now,
            });
        },
        withdrawMarketListing: async (tenantId, id, now) =>
        {
            const found = state.marketListings[id];

            if (found === undefined || !ofOrg(found, tenantId))
            {
                return undefined;
            }

            return found.withdrawn ? filled(state, found) : put({ ...found, withdrawn: true, updatedAt: now });
        },
        withdrawMarketListingsBy: async (tenantId, publishedBy, now) =>
        {
            const doomed = all().filter((row) => ofOrg(row, tenantId) && row.publisher.kind === "person" && row.publisher.userId === publishedBy && !row.withdrawn);

            for (const row of doomed)
            {
                state.marketListings[row.id] = { ...row, withdrawn: true, updatedAt: now };
            }

            if (doomed.length > 0)
            {
                save();
            }

            return doomed.length;
        },
        listTenantMarketListings: async (tenantId, filter = {}) =>
            all()
                .filter((row) => row.publisher.kind === "person" && row.publisher.tenantId === tenantId
                    && (filter.agentId === undefined || row.publisher.agentId === filter.agentId)
                    && (filter.publishedBy === undefined || row.publisher.userId === filter.publishedBy))
                .map((row) => filled(state, row)),
        getMarketListing: async (id) =>
        {
            const found = state.marketListings[id];

            return found === undefined ? undefined : filled(state, found);
        },
        listMarketListings: async (filter = {}) =>
            all()
                .map((row) => filled(state, row))
                .filter((row) => (filter.standing !== true || (!row.withdrawn && row.version !== undefined)) && (filter.inReview !== true || (!row.withdrawn && row.latestReview === "in_review"))),
        getMarketVersion: async (listingId, version) =>
        {
            const found = versionOf(state, listingId, version);

            return found === undefined ? undefined : structuredClone(found);
        },
        decideMarketVersion: async (listingId, version, decision) =>
        {
            const listing = state.marketListings[listingId];
            const found = versionOf(state, listingId, version);

            if (listing === undefined || found === undefined)
            {
                return undefined;
            }

            if (found.review !== "in_review")
            {
                return "not-in-review";
            }

            const decided: MarketListingVersion = {
                ...found,
                review: decision.review,
                reviewedAt: decision.now,
                reviewedBy: decision.by,
                ...(decision.review === "rejected" && decision.reason !== undefined ? { rejectReason: decision.reason } : {}),
            };

            state.marketVersions[listingId] = (state.marketVersions[listingId] ?? []).map((row) => (row.version === version ? decided : row));

            const stands = decision.review === "approved" && version > (listing.version ?? 0);

            return put({ ...listing, ...(stands ? { version } : {}), updatedAt: decision.now });
        },
        syncOperatorListing: async (input) =>
        {
            const found = all().find((row) => row.publisher.kind === "operator" && row.publisher.key === input.key);

            if (found === undefined)
            {
                addVersion({ listingId: input.id, version: 1, config: input.config, review: "approved", submittedAt: input.now, reviewedAt: input.now });

                return put({ id: input.id, publisher: { kind: "operator", key: input.key }, categories: [...input.categories], version: 1, latestVersion: 1, withdrawn: false, publishedAt: input.now, updatedAt: input.now });
            }

            const changed = !sameConfig(versionOf(state, found.id, found.latestVersion)?.config, input.config);
            const next = found.latestVersion + 1;

            if (!changed && !found.withdrawn && sameConfig(found.categories, input.categories))
            {
                return filled(state, found);
            }

            if (changed)
            {
                addVersion({ listingId: found.id, version: next, config: input.config, review: "approved", submittedAt: input.now, reviewedAt: input.now });
            }

            return put({ ...found, categories: [...input.categories], ...(changed ? { version: next, latestVersion: next } : {}), withdrawn: false, updatedAt: input.now });
        },
        withdrawOperatorListings: async (keep, now) =>
        {
            const doomed = all().filter((row) => row.publisher.kind === "operator" && !keep.includes(row.publisher.key) && !row.withdrawn);

            for (const row of doomed)
            {
                state.marketListings[row.id] = { ...row, withdrawn: true, updatedAt: now };
            }

            if (doomed.length > 0)
            {
                save();
            }

            return doomed.length;
        },
    };
};
