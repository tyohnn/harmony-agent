import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";

import { storeContract } from "@os-playground/agents/contract";

import { postgresStore, type PostgresStore } from "./postgres-store";

/**
 * Postgres 장부의 계약과 RLS. `DATABASE_URL` 이 있을 때만 돈다(`scripts/db-local.sh` 가 로컬 클러스터를 띄우고 주소를 찍는다).
 *
 * ⚠ 테스트마다 테넌트를 통째로 비운다. 다른 일에 쓰는 DB 를 가리키지 않는다.
 */
const url = process.env["DATABASE_URL"];
const opened: Array<PostgresStore> = [];

afterAll(async () =>
{
    await Promise.all(opened.map((store) => store.close()));
});

const fresh = async (): Promise<PostgresStore> =>
{
    const store = postgresStore(url ?? "");
    const client = new pg.Client({ connectionString: url });

    opened.push(store);
    await client.connect();
    await client.query("truncate os.tenant cascade");
    await client.end();

    return store;
};

describe.skipIf(url === undefined)("Postgres", () =>
{
    storeContract("Postgres", fresh);

    it("RLS: 로그인한 사람은 자기가 멤버인 테넌트의 세션만 읽고, 쓰지는 못한다", async () =>
    {
        const store = await fresh();
        const mine = "00000000-0000-4000-8000-0000000000c1";
        const theirs = "00000000-0000-4000-8000-0000000000c2";
        const me = "00000000-0000-4000-8000-0000000000d1";
        const header = { kind: "header", version: 1, prompt: "p", model: "m", recordedAt: "2026-11-04T00:00:00.000Z", sdkVersion: "0" } as const;

        await store.ensureTenant({ id: mine, name: "내 것" });
        await store.ensureTenant({ id: theirs, name: "남의 것" });
        await store.createSession({ id: crypto.randomUUID(), tenantId: mine, header, createdAt: "2026-11-04T00:00:00.000Z" });
        await store.createSession({ id: crypto.randomUUID(), tenantId: theirs, header, createdAt: "2026-11-04T00:00:00.000Z" });

        const client = new pg.Client({ connectionString: url });

        await client.connect();
        await client.query("insert into os.member (tenant_id, user_id) values ($1, $2)", [mine, me]);
        await client.query("begin");
        await client.query("set local role authenticated");
        await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: me, role: "authenticated" })]);

        const seen = await client.query<{ tenant_id: string }>("select tenant_id from os.session");
        const write = await client.query("insert into os.session (id, tenant_id, header, created_at, updated_at) values (gen_random_uuid(), $1, '{}', now(), now())", [mine]).then(() => "written", (error: Error) => error.message);

        await client.query("rollback");
        await client.end();

        expect(seen.rows.map((row) => row.tenant_id)).toEqual([mine]);
        expect(write).toMatch(/permission denied/);
    });

    it("덧붙이기만 하는 표는 고치지 못한다", async () =>
    {
        const store = await fresh();
        const tenantId = "00000000-0000-4000-8000-0000000000e1";
        const id = crypto.randomUUID();

        await store.ensureTenant({ id: tenantId, name: "가" });
        await store.createSession({ id, tenantId, header: { kind: "header", version: 1, prompt: "p", model: "m", recordedAt: "2026-11-04T00:00:00.000Z", sdkVersion: "0" }, createdAt: "2026-11-04T00:00:00.000Z" });
        await store.appendEvent(id, { kind: "event", at: 1, event: { kind: "user.said", text: "하나" } }, "2026-11-04T00:00:01.000Z");

        const client = new pg.Client({ connectionString: url });

        await client.connect();

        const update = await client.query("update os.session_event set entry = '{}' where session_id = $1", [id]).then(() => "updated", (error: Error) => error.message);

        await client.end();

        expect(update).toMatch(/덧붙이기만 하는 표/);
    });
});
