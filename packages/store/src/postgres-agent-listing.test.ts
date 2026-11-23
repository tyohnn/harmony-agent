import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";

import { AGENT_LISTING_SCOPES, AGENT_LISTING_STATUSES, blankConfig } from "@os-playground/agents";

import { postgresStore, type PostgresStore } from "./postgres-store";

/**
 * 마이그레이션 `20261122000000_agent_listing.sql` 의 제약과 트리거(2026-11-23). 계약(`contract-agent-listings.ts`)이 못 보는 것만 잰다:
 * 원본 정의가 지워질 때와 표의 검사 제약이다. 메모리 DB 에는 정의를 지우는 연산이 없다.
 *
 * ⚠ `DATABASE_URL` 이 있을 때만 실행되고, 테넌트를 통째로 비운다.
 */
const url = process.env["DATABASE_URL"];
const opened: Array<PostgresStore> = [];

afterAll(async () =>
{
    await Promise.all(opened.map((store) => store.close()));
});

const at = "2026-11-23T00:00:00.000Z";
const id = (): string => crypto.randomUUID();

describe.skipIf(url === undefined)("Postgres 의 에이전트 게시본", () =>
{
    it("원본 정의가 지워지면 게시본은 거둠으로 남고, 그 게시본으로 고용한 에이전트와 버전의 설정도 남는다", async () =>
    {
        const client = new pg.Client({ connectionString: url });

        await client.connect();

        const store = postgresStore(url ?? "");

        opened.push(store);

        const tenant = id();

        await store.ensureTenant({ id: tenant, name: "게시 조직" }, at);

        const maker = id();
        const agent = await store.createAgent(tenant, { id: id(), config: blankConfig("조사"), now: at, createdBy: maker });
        const listing = await store.publishAgentListing(tenant, { id: id(), agentId: agent.id, scope: "org", publishedBy: maker, version: 1, config: agent.config, now: at });
        const memory = await store.createMemoryStore(tenant, { id: id(), name: "받은", createdAt: at });
        const hired = await store.hire(tenant, { id: id(), listingId: listing?.id ?? "", agentVersion: 1, name: "받은 조사", home: "/homes/taken", memoryStoreId: memory.id, hiredAt: at, hiredBy: id() });

        await client.query("delete from os.agent where id = $1", [agent.id]);

        const kept = await store.getAgentListing(tenant, listing?.id ?? "");

        expect(kept?.status).toBe("withdrawn");
        expect(kept).not.toHaveProperty("agentId");
        expect((await store.getAgentListingVersion(tenant, listing?.id ?? "", 1))?.config.name).toBe("조사");
        expect(await store.getAgentInstance(tenant, hired?.id ?? "")).toMatchObject({ listingId: listing?.id, agentVersion: 1 });

        await client.end();
    });

    it("표는 원본 없이 게시 중인 게시본과, 정의와 게시본을 함께 가리키거나 아무것도 가리키지 않는 고용한 에이전트를 받지 않는다", async () =>
    {
        const client = new pg.Client({ connectionString: url });

        await client.connect();

        const tenant = id();

        await client.query("insert into os.tenant (id, name) values ($1, '제약 조직')", [tenant]);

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
            "insert into os.agent_listing (id, tenant_id, agent_id, published_by, scope, status, version, name, published_at, status_changed_at) values ($1, $2, null, 'u', 'org', 'published', 1, 'x', now(), now())",
            [id(), tenant],
        )).toMatch(/agent_listing_orphan_check/);
        expect(await attempt(
            "insert into os.agent_listing (id, tenant_id, agent_id, published_by, scope, status, version, name, published_at, status_changed_at) values ($1, $2, null, 'u', 'team', 'withdrawn', 1, 'x', now(), now())",
            [id(), tenant],
        )).toMatch(/agent_listing_scope_check/);

        const memory = id();

        await client.query("insert into os.memory_store (id, tenant_id, name, created_at) values ($1, $2, 'm', now())", [memory, tenant]);

        expect(await attempt(
            "insert into os.agent_instance (id, tenant_id, agent_id, listing_id, name, home, memory_store_id, hired_at) values ($1, $2, null, null, 'x', '/h', $3, now())",
            [id(), tenant, memory],
        )).toMatch(/agent_instance_source_check/);

        await client.end();
    });

    it("범위와 상태의 검사 제약은 도메인의 이름과 같다", async () =>
    {
        const client = new pg.Client({ connectionString: url });

        await client.connect();

        const checks = (await client.query<{ name: string; definition: string }>(
            "select conname as name, pg_get_constraintdef(oid) as definition from pg_constraint where conname in ('agent_listing_scope_check', 'agent_listing_status_check')",
        )).rows;

        await client.end();

        const values = (name: string): ReadonlyArray<string> => [...(checks.find((row) => row.name === name)?.definition ?? "").matchAll(/'([a-z_]+)'/g)].map((match) => match[1] ?? "").sort();

        expect(values("agent_listing_scope_check")).toEqual([...AGENT_LISTING_SCOPES].sort());
        expect(values("agent_listing_status_check")).toEqual([...AGENT_LISTING_STATUSES].sort());
    });
});
