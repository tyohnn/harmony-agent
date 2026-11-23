import { storedConfig, type AgentConfig, type MarketCategory, type MarketListing, type MarketListingVersion, type MarketReview, type Store } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres DB 의 에이전트 마켓플레이스(`os.agent_market_listing` · `os.agent_market_version`, `20261123000000`, 2026-11-23). `postgres-store.ts` 가 같은 풀을 넘긴다.
 *
 * ⚠ 전역 표라 읽기와 심사는 조직을 가리지 않는다. 올리기 · 거두기 · 올린 줄의 목록은 올린 조직(`tenant_id`)으로 좁힌다(스킬의 `postgres-skill-listings.ts` 와 같다).
 * ⚠ 이름 · 설명 · 마지막 버전의 심사는 줄에 두지 않고 버전에서 읽는다(`LISTING`).
 * ⚠ 올린 사람(`published_by`)은 처음 세울 때만 적고 바꾸지 않는다. 같은 정의의 줄을 다른 사람이 다시 올리면 받지 않는다.
 * ⚠ 번호가 uuid 꼴이 아니면 Postgres 가 던진다. 묻기 전에 걸러 없는 것으로 답한다.
 */
interface ListingRow
{
    id: string;
    tenant_id: string | null;
    agent_id: string | null;
    published_by: string | null;
    operator_key: string | null;
    categories: Array<MarketCategory>;
    version: number | null;
    latest_version: number;
    withdrawn_at: Date | null;
    published_at: Date;
    updated_at: Date;
    latest_review: MarketReview;
    reject_reason: string | null;
    name: string | null;
    description: string | null;
}

interface VersionRow
{
    listing_id: string;
    version: number;
    config: AgentConfig;
    review: MarketReview;
    reject_reason: string | null;
    submitted_at: Date;
    reviewed_at: Date | null;
    reviewed_by: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 줄과 버전에서 읽는 칸. 이름 · 설명은 서 있는 버전의 것이고 없으면 마지막 버전의 것이다 */
const LISTING = `
    select l.*, lv.review as latest_review, lv.reject_reason,
           coalesce(sv.config, lv.config) ->> 'name' as name, coalesce(sv.config, lv.config) ->> 'description' as description
    from os.agent_market_listing l
    join os.agent_market_version lv on lv.listing_id = l.id and lv.version = l.latest_version
    left join os.agent_market_version sv on sv.listing_id = l.id and sv.version = l.version`;

const toListing = (row: ListingRow): MarketListing => ({
    id: row.id,
    publisher: row.operator_key !== null
        ? { kind: "operator", key: row.operator_key }
        : { kind: "person", tenantId: row.tenant_id ?? "", userId: row.published_by ?? "", ...(row.agent_id === null ? {} : { agentId: row.agent_id }) },
    categories: row.categories,
    ...(row.version === null ? {} : { version: row.version }),
    latestVersion: row.latest_version,
    latestReview: row.latest_review,
    ...(row.reject_reason === null ? {} : { rejectReason: row.reject_reason }),
    name: row.name ?? "",
    ...(row.description === null ? {} : { description: row.description }),
    withdrawn: row.withdrawn_at !== null,
    publishedAt: iso(row.published_at),
    updatedAt: iso(row.updated_at),
});

const toVersion = (row: VersionRow): MarketListingVersion => ({
    listingId: row.listing_id,
    version: row.version,
    config: storedConfig(row.config),
    review: row.review,
    ...(row.reject_reason === null ? {} : { rejectReason: row.reject_reason }),
    submittedAt: iso(row.submitted_at),
    ...(row.reviewed_at === null ? {} : { reviewedAt: iso(row.reviewed_at) }),
    ...(row.reviewed_by === null ? {} : { reviewedBy: row.reviewed_by }),
});

type MarketMethods =
    | "submitMarketVersion"
    | "withdrawMarketListing"
    | "withdrawMarketListingsBy"
    | "listTenantMarketListings"
    | "getMarketListing"
    | "listMarketListings"
    | "getMarketVersion"
    | "decideMarketVersion"
    | "syncOperatorListing"
    | "withdrawOperatorListings";

export const postgresAgentMarket = ({ rows, transaction }: Database): Pick<Store, MarketMethods> =>
{
    const one = async (id: string): Promise<MarketListing | undefined> =>
    {
        const [row] = await rows<ListingRow>(`${LISTING} where l.id = $1`, [id]);

        return row === undefined ? undefined : toListing(row);
    };

    return {
        submitMarketVersion: async (tenantId, input) =>
        {
            const id = await transaction(async (client) =>
            {
                const agent = await client.query("select 1 from os.agent where tenant_id = $1 and id = $2 for update", [tenantId, input.agentId]);

                if (agent.rowCount === 0)
                {
                    return undefined;
                }

                // ⚠ 처음이면 줄을 세운다. 버전은 아래에서 더하고 줄의 마지막 버전을 그 뒤에 고친다(버전 외래 키보다 줄이 먼저다)
                await client.query(
                    `insert into os.agent_market_listing (id, tenant_id, agent_id, published_by, categories, latest_version, published_at, updated_at)
                     values ($1, $2, $3, $4, $5, $6, $7, $7)
                     on conflict (agent_id) where agent_id is not null do nothing`,
                    [input.id, tenantId, input.agentId, input.publishedBy, [...input.categories], input.version, input.now],
                );

                const listing = (await client.query<{ id: string; published_by: string | null }>("select id, published_by from os.agent_market_listing where tenant_id = $1 and agent_id = $2 for update", [tenantId, input.agentId])).rows[0];

                // ⚠ 같은 정의의 줄을 다른 사람이 올렸으면 받지 않는다. 올린 사람을 덮어쓰면 그 사람의 게시본을 가로챈다(2026-11-23 보안 리뷰)
                if (listing === undefined || listing.published_by !== input.publishedBy)
                {
                    return undefined;
                }

                await client.query(
                    `insert into os.agent_market_version (listing_id, version, config, review, submitted_at) values ($1, $2, $3, 'in_review', $4)
                     on conflict (listing_id, version) do update set review = 'in_review', reject_reason = null, reviewed_at = null, reviewed_by = null, submitted_at = excluded.submitted_at
                     where os.agent_market_version.review = 'rejected'`,
                    [listing.id, input.version, JSON.stringify(input.config), input.now],
                );
                await client.query(
                    `update os.agent_market_listing set categories = $2, latest_version = greatest(latest_version, $3), withdrawn_at = null, updated_at = $4
                     where id = $1`,
                    [listing.id, [...input.categories], input.version, input.now],
                );

                return listing.id;
            });

            return id === undefined ? undefined : one(id);
        },
        withdrawMarketListing: async (tenantId, id, now) =>
        {
            if (!UUID.test(id))
            {
                return undefined;
            }

            const [row] = await rows<{ id: string }>(
                "update os.agent_market_listing set withdrawn_at = coalesce(withdrawn_at, $3::timestamptz), updated_at = case when withdrawn_at is null then $3::timestamptz else updated_at end where tenant_id = $1 and id = $2 returning id",
                [tenantId, id, now],
            );

            return row === undefined ? undefined : one(row.id);
        },
        withdrawMarketListingsBy: async (tenantId, publishedBy, now) =>
            (await rows<{ id: string }>(
                "update os.agent_market_listing set withdrawn_at = $3, updated_at = $3 where tenant_id = $1 and published_by = $2 and withdrawn_at is null returning id",
                [tenantId, publishedBy, now],
            )).length,
        listTenantMarketListings: async (tenantId, filter = {}) =>
            (await rows<ListingRow>(
                `${LISTING} where l.tenant_id = $1 and ($2::uuid is null or l.agent_id = $2) and ($3::text is null or l.published_by = $3) order by l.published_at, l.id`,
                [tenantId, filter.agentId ?? null, filter.publishedBy ?? null],
            )).map(toListing),
        getMarketListing: async (id) => (UUID.test(id) ? one(id) : undefined),
        listMarketListings: async (filter = {}) =>
            (await rows<ListingRow>(
                `${LISTING}
                 where ($1::boolean is not true or (l.withdrawn_at is null and l.version is not null))
                   and ($2::boolean is not true or (l.withdrawn_at is null and lv.review = 'in_review'))
                 order by l.published_at, l.id`,
                [filter.standing ?? null, filter.inReview ?? null],
            )).map(toListing),
        getMarketVersion: async (listingId, version) =>
        {
            if (!UUID.test(listingId))
            {
                return undefined;
            }

            const [row] = await rows<VersionRow>("select * from os.agent_market_version where listing_id = $1 and version = $2", [listingId, version]);

            return row === undefined ? undefined : toVersion(row);
        },
        decideMarketVersion: async (listingId, version, decision) =>
        {
            if (!UUID.test(listingId))
            {
                return undefined;
            }

            const outcome = await transaction(async (client) =>
            {
                const found = (await client.query<{ review: MarketReview }>("select review from os.agent_market_version where listing_id = $1 and version = $2 for update", [listingId, version])).rows[0];

                if (found === undefined)
                {
                    return undefined;
                }

                if (found.review !== "in_review")
                {
                    return "not-in-review" as const;
                }

                await client.query(
                    "update os.agent_market_version set review = $3, reject_reason = $4, reviewed_at = $5, reviewed_by = $6 where listing_id = $1 and version = $2",
                    [listingId, version, decision.review, decision.review === "rejected" ? decision.reason ?? null : null, decision.now, decision.by],
                );
                await client.query(
                    `update os.agent_market_listing set version = case when $3 = 'approved' and $2 > coalesce(version, 0) then $2 else version end, updated_at = $4
                     where id = $1`,
                    [listingId, version, decision.review, decision.now],
                );

                return "decided" as const;
            });

            return outcome === "decided" ? one(listingId) : outcome;
        },
        syncOperatorListing: async (input) =>
        {
            const id = await transaction(async (client) =>
            {
                await client.query(
                    `insert into os.agent_market_listing (id, operator_key, categories, version, latest_version, published_at, updated_at)
                     values ($1, $2, $3, 1, 1, $4, $4)
                     on conflict (operator_key) do nothing`,
                    [input.id, input.key, [...input.categories], input.now],
                );

                const listing = (await client.query<{ id: string; latest_version: number; categories: Array<string>; withdrawn_at: Date | null }>(
                    "select id, latest_version, categories, withdrawn_at from os.agent_market_listing where operator_key = $1 for update",
                    [input.key],
                )).rows[0];

                if (listing === undefined)
                {
                    throw new Error(`운영의 마켓 게시본을 세우지 못했어요: ${input.key}`);
                }

                const made = await client.query(
                    "insert into os.agent_market_version (listing_id, version, config, review, submitted_at, reviewed_at) values ($1, 1, $2, 'approved', $3, $3) on conflict (listing_id, version) do nothing",
                    [listing.id, JSON.stringify(input.config), input.now],
                );

                if (made.rowCount === 1)
                {
                    return listing.id;
                }

                const same = (await client.query("select 1 from os.agent_market_version where listing_id = $1 and version = $2 and config = $3::jsonb", [listing.id, listing.latest_version, JSON.stringify(input.config)])).rowCount === 1;
                const sameCategories = JSON.stringify(listing.categories) === JSON.stringify(input.categories);

                if (same && sameCategories && listing.withdrawn_at === null)
                {
                    return listing.id;
                }

                const next = listing.latest_version + 1;

                if (!same)
                {
                    await client.query(
                        "insert into os.agent_market_version (listing_id, version, config, review, submitted_at, reviewed_at) values ($1, $2, $3, 'approved', $4, $4)",
                        [listing.id, next, JSON.stringify(input.config), input.now],
                    );
                }

                await client.query(
                    "update os.agent_market_listing set categories = $2, version = case when $3 then $4 else version end, latest_version = case when $3 then $4 else latest_version end, withdrawn_at = null, updated_at = $5 where id = $1",
                    [listing.id, [...input.categories], !same, next, input.now],
                );

                return listing.id;
            });
            const found = await one(id);

            if (found === undefined)
            {
                throw new Error(`운영의 마켓 게시본을 읽지 못했어요: ${input.key}`);
            }

            return found;
        },
        withdrawOperatorListings: async (keep, now) =>
            (await rows<{ id: string }>(
                "update os.agent_market_listing set withdrawn_at = $2, updated_at = $2 where operator_key is not null and not (operator_key = any($1::text[])) and withdrawn_at is null returning id",
                [[...keep], now],
            )).length,
    };
};
