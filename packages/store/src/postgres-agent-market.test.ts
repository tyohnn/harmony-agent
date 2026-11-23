import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";

import { blankConfig, MARKET_CATEGORIES, MARKET_REVIEWS } from "@os-playground/agents";

import { postgresStore, type PostgresStore } from "./postgres-store";

/**
 * 마이그레이션 `20261123000000_agent_market.sql` 의 제약과 트리거(2026-11-23). 계약(`contract-agent-market.ts`)이 못 보는 것만 잰다:
 * 원본 정의와 올린 조직이 지워질 때와 표의 검사 제약이다. 메모리 DB 에는 정의 · 조직을 지우는 연산이 없다.
 *
 * ⚠ `DATABASE_URL` 이 있을 때만 실행된다.
 */
const url = process.env["DATABASE_URL"];
const opened: Array<PostgresStore> = [];

afterAll(async () =>
{
    await Promise.all(opened.map((store) => store.close()));
});

const at = "2026-11-23T00:00:00.000Z";
const id = (): string => crypto.randomUUID();

describe.skipIf(url === undefined)("Postgres 의 에이전트 마켓플레이스", () =>
{
    it("올린 조직이 지워지면 마켓 게시본은 거둠으로 남고, 다른 조직이 그 게시본으로 고용한 에이전트와 버전의 설정도 남는다", async () =>
    {
        const client = new pg.Client({ connectionString: url });

        await client.connect();

        const store = postgresStore(url ?? "");

        opened.push(store);

        const maker = id();
        const taker = id();

        await store.ensureTenant({ id: maker, name: "올린 조직" }, at);
        await store.ensureTenant({ id: taker, name: "받은 조직" }, at);

        const agent = await store.createAgent(maker, { id: id(), config: { ...blankConfig("마켓 조사"), apps: [] }, now: at, createdBy: id() });
        const listing = await store.submitMarketVersion(maker, { id: id(), agentId: agent.id, publishedBy: "u-maker", version: 1, config: agent.config, categories: ["research"], now: at });

        await store.decideMarketVersion(listing?.id ?? "", 1, { review: "approved", by: "reviewer", now: at });

        const memory = await store.createMemoryStore(taker, { id: id(), name: "받은", createdAt: at });
        const hired = await store.hire(taker, { id: id(), marketListingId: listing?.id ?? "", agentVersion: 1, name: "받은 조사", home: "/homes/market", memoryStoreId: memory.id, hiredAt: at, hiredBy: id() });

        await client.query("delete from os.tenant where id = $1", [maker]);

        const kept = await store.getMarketListing(listing?.id ?? "");

        expect(kept?.withdrawn).toBe(true);
        expect(kept?.publisher).toEqual({ kind: "person", tenantId: "", userId: "u-maker" });
        expect((await store.getMarketVersion(listing?.id ?? "", 1))?.config.name).toBe("마켓 조사");
        expect(await store.getAgentInstance(taker, hired?.id ?? "")).toMatchObject({ marketListingId: listing?.id, agentVersion: 1 });

        await client.end();
    });

    it("표는 원본 없이 서 있는 사람의 게시본, 이유 없는 거절, 운영과 사람을 함께 적은 줄, 두 곳 이상을 가리키는 고용한 에이전트를 받지 않는다", async () =>
    {
        const client = new pg.Client({ connectionString: url });

        await client.connect();

        const tenant = id();

        await client.query("insert into os.tenant (id, name) values ($1, '마켓 제약 조직')", [tenant]);

        const attempt = async (text: string, values: ReadonlyArray<unknown>): Promise<string> =>
        {
            try
            {
                await client.query(text, [...values]);

                return "ok";
            }
            catch (error)
            {
                return error instanceof Error ? error.message : "error";
            }
        };

        expect(await attempt(
            "insert into os.agent_market_listing (id, tenant_id, published_by, latest_version, published_at, updated_at) values ($1, $2, 'u', 1, now(), now())",
            [id(), tenant],
        )).toMatch(/agent_market_listing_orphan_check/);
        expect(await attempt(
            "insert into os.agent_market_listing (id, published_by, operator_key, latest_version, published_at, updated_at) values ($1, 'u', $2, 1, now(), now())",
            [id(), `key-${id()}`],
        )).toMatch(/agent_market_listing_publisher_check/);
        expect(await attempt(
            "insert into os.agent_market_listing (id, operator_key, categories, latest_version, published_at, updated_at) values ($1, $2, array['sales'], 1, now(), now())",
            [id(), `key-${id()}`],
        )).toMatch(/agent_market_listing_categories_check/);

        const operator = id();

        await client.query("insert into os.agent_market_listing (id, operator_key, latest_version, published_at, updated_at) values ($1, $2, 1, now(), now())", [operator, `key-${operator}`]);

        expect(await attempt(
            "insert into os.agent_market_version (listing_id, version, config, review, submitted_at) values ($1, 1, '{}', 'rejected', now())",
            [operator],
        )).toMatch(/agent_market_version_reason_check/);

        await client.query("insert into os.agent_market_version (listing_id, version, config, review, submitted_at) values ($1, 1, '{}', 'approved', now())", [operator]);

        const memory = id();
        const agent = id();

        await client.query("insert into os.memory_store (id, tenant_id, name, created_at) values ($1, $2, 'm', now())", [memory, tenant]);
        await client.query("insert into os.agent (id, tenant_id, created_at, updated_at) values ($1, $2, now(), now())", [agent, tenant]);

        expect(await attempt(
            "insert into os.agent_instance (id, tenant_id, agent_id, market_listing_id, agent_version, name, home, memory_store_id, hired_at) values ($1, $2, $3, $4, 1, 'x', '/h', $5, now())",
            [id(), tenant, agent, operator, memory],
        )).toMatch(/agent_instance_source_check/);

        await client.end();
    });

    it("심사 상태와 갈래의 검사 제약은 도메인의 이름과 같다", async () =>
    {
        const client = new pg.Client({ connectionString: url });

        await client.connect();

        const checks = (await client.query<{ name: string; definition: string }>(
            "select conname as name, pg_get_constraintdef(oid) as definition from pg_constraint where conname in ('agent_market_version_review_check', 'agent_market_listing_categories_check')",
        )).rows;

        await client.end();

        const values = (name: string): ReadonlyArray<string> => [...(checks.find((row) => row.name === name)?.definition ?? "").matchAll(/'([a-z_]+)'/g)].map((match) => match[1] ?? "").sort();

        expect(values("agent_market_version_review_check")).toEqual([...MARKET_REVIEWS].sort());
        expect(values("agent_market_listing_categories_check")).toEqual([...MARKET_CATEGORIES].sort());
    });
});
