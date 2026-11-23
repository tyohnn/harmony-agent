import { storedConfig, type AgentConfig, type AgentListing, type AgentListingScope, type AgentListingStatus, type AgentListingVersion, type Store } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres DB 의 에이전트 게시본(`os.agent_listing` · `os.agent_listing_version`, 2026-11-23, `20261122000000_agent_listing.sql`).
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. 다른 조직의 게시본과 그 버전은 없는 것으로 답한다.
 * ⚠ 정의 · 범위마다 한 줄이다(`agent_listing_source`). 다시 게시하면 같은 줄에 버전을 더하고(이미 있는 버전은 두고) 마지막 버전 · 이름 · 상태를 바꾼다.
 */
interface ListingRow
{
    id: string;
    tenant_id: string;
    agent_id: string | null;
    published_by: string;
    scope: AgentListingScope;
    status: AgentListingStatus;
    version: number;
    name: string;
    description: string | null;
    published_at: Date;
    status_changed_at: Date;
}

interface ListingVersionRow
{
    listing_id: string;
    version: number;
    config: AgentConfig;
    published_at: Date;
}

const toListing = (row: ListingRow): AgentListing => ({
    id: row.id,
    tenantId: row.tenant_id,
    ...(row.agent_id === null ? {} : { agentId: row.agent_id }),
    publishedBy: row.published_by,
    scope: row.scope,
    status: row.status,
    version: row.version,
    name: row.name,
    ...(row.description === null ? {} : { description: row.description }),
    publishedAt: iso(row.published_at),
    statusChangedAt: iso(row.status_changed_at),
});

const toListingVersion = (row: ListingVersionRow): AgentListingVersion =>
    ({ listingId: row.listing_id, version: row.version, config: storedConfig(row.config), publishedAt: iso(row.published_at) });

type ListingMethods = "publishAgentListing" | "withdrawAgentListing" | "withdrawAgentListingsBy" | "getAgentListing" | "listAgentListings" | "getAgentListingVersion";

export const postgresAgentListings = ({ rows, transaction }: Database): Pick<Store, ListingMethods> => ({
    publishAgentListing: async (tenantId, input) => transaction(async (client) =>
    {
        const agent = await client.query("select 1 from os.agent where tenant_id = $1 and id = $2 for update", [tenantId, input.agentId]);

        if (agent.rowCount === 0)
        {
            return undefined;
        }

        // ⚠ 처음이면 줄을 세운다. 이름은 아래에서 마지막 버전의 것으로 다시 적는다
        await client.query(
            `insert into os.agent_listing (id, tenant_id, agent_id, published_by, scope, status, version, name, description, published_at, status_changed_at)
             values ($1, $2, $3, $4, $5, 'published', $6, $7, $8, $9, $9)
             on conflict (tenant_id, agent_id, scope) where agent_id is not null do nothing`,
            [input.id, tenantId, input.agentId, input.publishedBy, input.scope, input.version, input.config.name, input.config.description ?? null, input.now],
        );

        const listing = (await client.query<{ id: string }>("select id from os.agent_listing where tenant_id = $1 and agent_id = $2 and scope = $3 for update", [tenantId, input.agentId, input.scope])).rows[0];

        if (listing === undefined)
        {
            return undefined;
        }

        await client.query(
            "insert into os.agent_listing_version (listing_id, tenant_id, version, config, published_at) values ($1, $2, $3, $4, $5) on conflict (listing_id, version) do nothing",
            [listing.id, tenantId, input.version, JSON.stringify(input.config), input.now],
        );

        const updated = await client.query<ListingRow>(
            `update os.agent_listing l set
                 published_by = $3,
                 status = 'published',
                 status_changed_at = $4,
                 version = v.version,
                 name = v.config ->> 'name',
                 description = v.config ->> 'description'
             from (select version, config from os.agent_listing_version where listing_id = $2 order by version desc limit 1) v
             where l.tenant_id = $1 and l.id = $2
             returning l.*`,
            [tenantId, listing.id, input.publishedBy, input.now],
        );
        const row = updated.rows[0];

        return row === undefined ? undefined : toListing(row);
    }),
    withdrawAgentListing: async (tenantId, id, now) =>
    {
        const [row] = await rows<ListingRow>(
            `update os.agent_listing set status = 'withdrawn', status_changed_at = case when status = 'withdrawn' then status_changed_at else $3::timestamptz end
             where tenant_id = $1 and id = $2 returning *`,
            [tenantId, id, now],
        );

        return row === undefined ? undefined : toListing(row);
    },
    withdrawAgentListingsBy: async (tenantId, publishedBy, now) =>
        (await rows<{ id: string }>(
            "update os.agent_listing set status = 'withdrawn', status_changed_at = $3 where tenant_id = $1 and published_by = $2 and status <> 'withdrawn' returning id",
            [tenantId, publishedBy, now],
        )).length,
    getAgentListing: async (tenantId, id) =>
    {
        const [row] = await rows<ListingRow>("select * from os.agent_listing where tenant_id = $1 and id = $2", [tenantId, id]);

        return row === undefined ? undefined : toListing(row);
    },
    listAgentListings: async (tenantId, filter = {}) =>
        (await rows<ListingRow>(
            `select * from os.agent_listing
             where tenant_id = $1 and ($2::text is null or status = $2) and ($3::uuid is null or agent_id = $3) and ($4::text is null or published_by = $4)
             order by published_at, id`,
            [tenantId, filter.status ?? null, filter.agentId ?? null, filter.publishedBy ?? null],
        )).map(toListing),
    getAgentListingVersion: async (tenantId, listingId, version) =>
    {
        const [row] = await rows<ListingVersionRow>(
            "select listing_id, version, config, published_at from os.agent_listing_version where tenant_id = $1 and listing_id = $2 and version = $3",
            [tenantId, listingId, version],
        );

        return row === undefined ? undefined : toListingVersion(row);
    },
});
