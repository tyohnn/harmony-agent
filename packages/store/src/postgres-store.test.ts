import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";

import { blankConfig, defaultEnvironmentDraft } from "@os-playground/agents";
import { coordinatorIn, storeContract } from "@os-playground/agents/contract";
import { SEO_GEO_TEAM } from "@os-playground/agents/testing/seo-geo-team";

import { postgresStore, type PostgresStore } from "./postgres-store";

/**
 * Postgres DB 의 계약과 RLS(모두 거절). `DATABASE_URL` 이 있을 때만 실행된다(`scripts/db-local.sh` 가 로컬 클러스터를 띄우고 주소를 찍는다).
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

    it("서버 둘이 같은 로컬 계정을 동시에 세워도 하나만 남고 둘 다 같은 계정을 돌려준다(첫 기동 때 창과 콘솔이 함께 시드를 세운다)", async () =>
    {
        const client = new pg.Client({ connectionString: url });
        const account = { userId: "00000000-0000-4000-8000-0000000001a1", email: "race@playground.local", name: "경합", passwordHash: "scrypt$test", createdAt: "2026-11-06T00:00:00.000Z" };

        await client.connect();
        await client.query("delete from os.local_account where email = $1", [account.email]);

        const stores = [await fresh(), await fresh(), await fresh(), await fresh()];
        const results = await Promise.all(stores.map((store) => store.ensureLocalAccount(account)));
        const { rows } = await client.query("select user_id from os.local_account where email = $1", [account.email]);

        await client.query("delete from os.local_account where email = $1", [account.email]);
        await client.end();

        expect(rows).toHaveLength(1);
        expect(results.map((row) => row.userId)).toEqual(stores.map(() => account.userId));
    });

    it("API 키를 걷기 전(2026-11-18)에 적힌 커넥터의 인증은 로그인으로 읽힌다: api_key 는 oauth 이고 oauth 의 apiKey 칸은 버린다", async () =>
    {
        const store = await fresh();
        const client = new pg.Client({ connectionString: url });
        const tag = crypto.randomUUID().slice(0, 8);
        const insert = async (id: string, auth: unknown): Promise<void> =>
        {
            await client.query(
                `insert into os.connector (id, slug, name, url, url_key, owner_kind, auth, status, created_at, updated_at)
                 values ($1, $2, $2, $3, $3, 'platform', $4, 'verified', now(), now())`,
                [id, id.slice("conn_".length), `https://${id.slice("conn_".length)}.example.com/mcp`, JSON.stringify(auth)],
            );
        };

        await client.connect();
        await insert(`conn_key-${tag}`, { type: "api_key" });
        await insert(`conn_both-${tag}`, { type: "oauth", clientId: "Iv1.abc", apiKey: true });

        const keyOnly = await store.getConnector(`conn_key-${tag}`);
        const both = await store.getConnector(`conn_both-${tag}`);

        await client.query("delete from os.connector where id in ($1, $2)", [`conn_key-${tag}`, `conn_both-${tag}`]);
        await client.end();

        expect(keyOnly?.auth).toEqual({ type: "oauth" });
        expect(both?.auth).toEqual({ type: "oauth", clientId: "Iv1.abc" });
    });

    it("RLS 는 모두 거절한다: 로그인한 사람도 표를 직접 읽거나 쓰지 못하고, 권한을 실수로 주어도 행이 보이지 않는다", async () =>
    {
        const store = await fresh();
        const tenantId = "00000000-0000-4000-8000-0000000000c1";
        const me = "00000000-0000-4000-8000-0000000000d1";

        await store.ensureTenant({ id: tenantId, name: "내 것" });
        await store.createSession({ id: crypto.randomUUID(), tenantId, header: { kind: "header", version: 1, prompt: "p", model: "m", recordedAt: "2026-11-04T00:00:00.000Z", sdkVersion: "0" }, createdAt: "2026-11-04T00:00:00.000Z" });

        const client = new pg.Client({ connectionString: url });
        // ⚠ 거절된 질의는 트랜잭션을 깨므로 시도마다 트랜잭션을 새로 열고 되돌린다
        const attempt = async (sql: string, grants: ReadonlyArray<string> = []): Promise<string> =>
        {
            await client.query("begin");

            for (const grant of grants)
            {
                await client.query(grant);
            }

            await client.query("set local role authenticated");
            await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: me, role: "authenticated" })]);

            const outcome = await client.query(sql).then((result) => `rows:${result.rowCount ?? 0}`, (error: Error) => error.message);

            await client.query("rollback");

            return outcome;
        };

        await client.connect();
        await client.query("insert into os.member (tenant_id, user_id) values ($1, $2)", [tenantId, me]);

        const read = await attempt("select * from os.session");
        const write = await attempt(`insert into os.session (id, tenant_id, header, created_at, updated_at) values (gen_random_uuid(), '${tenantId}', '{}', now(), now())`);
        const granted = await attempt("select * from os.session", ["grant usage on schema os to authenticated", "grant select on os.session to authenticated"]);

        await client.end();

        expect(read).toMatch(/permission denied/);
        expect(write).toMatch(/permission denied/);
        expect(granted).toBe("rows:0");
    });

    it("os 스키마의 모든 표는 RLS 를 켜고 모두 거절하는 정책을 두며, anon · authenticated 에게는 권한이 없고 서버만 읽고 쓴다. 새로 더한 표도 같다", async () =>
    {
        const client = new pg.Client({ connectionString: url });

        await client.connect();

        const tables = (await client.query<{ name: string; secured: boolean; denies: boolean; anon: boolean; authenticated: boolean; server: boolean }>(
            `select c.relname as name, c.relrowsecurity as secured,
                    exists (select 1 from pg_policies p where p.schemaname = 'os' and p.tablename = c.relname
                              and p.permissive = 'RESTRICTIVE' and p.cmd = 'ALL' and p.qual = 'false' and p.with_check = 'false') as denies,
                    has_table_privilege('anon', c.oid, 'select, insert, update, delete') as anon,
                    has_table_privilege('authenticated', c.oid, 'select, insert, update, delete') as authenticated,
                    has_table_privilege('service_role', c.oid, 'select') and has_table_privilege('service_role', c.oid, 'insert')
                      and has_table_privilege('service_role', c.oid, 'update') and has_table_privilege('service_role', c.oid, 'delete') as server
             from pg_class c join pg_namespace n on n.oid = c.relnamespace
             where n.nspname = 'os' and c.relkind = 'r' order by c.relname`,
        )).rows;

        await client.end();

        expect(tables.map((table) => table.name)).toEqual(expect.arrayContaining(["team", "team_member", "project_team", "project_invitee", "drive_space", "drive_file", "drive_file_version", "template", "template_version", "team_template", "app_grant", "plan_item", "session_wake", "app_call", "notification", "app_wake", "app_credential", "app_installation", "person_app", "person_app_grant", "link_preference", "app_tool_permission", "drive_download", "environment", "computer", "local_account", "invitation", "sdk_transcript", "system_turn", "system_turn_call", "system_turn_approval", "proxy_turn"]));
        expect(tables.filter((table) => !table.secured || !table.denies || table.anon || table.authenticated || !table.server).map((table) => table.name)).toEqual([]);
    });

    it("서버 둘(풀 둘)이 같은 앱의 자격 증명을 함께 잠가도 DB 가 하나씩 들이고, 뒤의 쪽은 앞선 쪽이 적은 줄을 읽는다", async () =>
    {
        const first = await fresh();
        const second = postgresStore(url ?? "");
        const tenantId = "00000000-0000-4000-8000-0000000000a9";
        const order: Array<string> = [];
        let release = (): void => undefined;
        const gate = new Promise<void>((resolve) =>
        {
            release = resolve;
        });

        opened.push(second);
        await first.ensureTenant({ id: tenantId, name: "가" });
        await first.saveAppCredential(tenantId, { appId: "sample-todo", holder: "person:u1", status: "connected", sealed: "v1.old", now: "2026-11-05T00:00:00.000Z" });

        const held = first.lockAppCredential(tenantId, "sample-todo", "person:u1", async () =>
        {
            order.push("first:in");
            await gate;
            await first.saveAppCredential(tenantId, { appId: "sample-todo", holder: "person:u1", status: "connected", sealed: "v1.new", now: "2026-11-05T00:01:00.000Z" });
            order.push("first:out");
        });

        for (let tries = 0; tries < 200 && !order.includes("first:in"); tries += 1)
        {
            await new Promise((resolve) => setTimeout(resolve, 10));
        }

        const waiting = second.lockAppCredential(tenantId, "sample-todo", "person:u1", async () =>
        {
            order.push("second:in");

            return (await second.getAppCredential(tenantId, "sample-todo", "person:u1"))?.sealed;
        });

        await new Promise((resolve) => setTimeout(resolve, 200));
        expect(order).toEqual(["first:in"]);
        release();
        await held;

        expect(await waiting).toBe("v1.new");
        expect(order).toEqual(["first:in", "first:out", "second:in"]);
    });

    it("세션은 다른 테넌트의 환경을 가리키지 못한다: 외래 키 (environment_id, tenant_id) 가 막는다", async () =>
    {
        const store = await fresh();
        const mine = "00000000-0000-4000-8000-0000000000f1";
        const theirs = "00000000-0000-4000-8000-0000000000f2";

        await store.ensureTenant({ id: mine, name: "가" });
        await store.ensureTenant({ id: theirs, name: "나" });

        const elsewhere = await store.createEnvironment(theirs, { ...defaultEnvironmentDraft(), name: "남의 환경", id: crypto.randomUUID(), now: "2026-11-05T00:00:00.000Z", createdBy: "00000000-0000-4000-8000-0000000000f3" });
        const header = { kind: "header", version: 1, prompt: "p", model: "m", recordedAt: "2026-11-05T00:00:00.000Z", sdkVersion: "0" } as const;

        await expect(store.createSession({ id: crypto.randomUUID(), tenantId: mine, header, createdAt: "2026-11-05T00:00:00.000Z", environmentId: elsewhere.id })).rejects.toThrow(/session_environment/);
    });

    it("고용한 에이전트의 실행 기록 표와 재실행 줄의 실행 번호 칸은 없다(20261119008000)", async () =>
    {
        await fresh();

        const client = new pg.Client({ connectionString: url });

        await client.connect();

        try
        {
            const table = await client.query("select 1 from information_schema.tables where table_schema = 'os' and table_name = 'deployment_run'");
            const column = await client.query("select 1 from information_schema.columns where table_schema = 'os' and table_name = 'app_wake' and column_name = 'run_id'");

            expect([table.rowCount, column.rowCount]).toEqual([0, 0]);
        }
        finally
        {
            await client.end();
        }
    });

    it("덧붙이기만 하는 표(세션의 이벤트 · 드라이브 파일의 버전 · 템플릿의 버전 · 앱이 한 일)는 고치지 못한다", async () =>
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
        const space = await store.ensureSpace(tenantId, { id: crypto.randomUUID(), scope: { kind: "org" }, createdAt: "2026-11-05T00:00:00.000Z" });

        await store.writeDriveFile(tenantId, space?.id ?? "", { id: crypto.randomUUID(), fileId: crypto.randomUUID(), path: "a.md", blob: { key: `drive/${tenantId}/${space?.id ?? ""}/f/${crypto.randomUUID()}`, size: 3, sha256: "a".repeat(64), mediaType: "text/markdown" }, author: { type: "user_actor", userId: "u" }, now: "2026-11-05T00:00:01.000Z" });

        const rewrite = await client.query("update os.drive_file_version set content = '고친 버전' where space_id = $1", [space?.id]).then(() => "updated", (error: Error) => error.message);
        const template = await store.createTemplate(tenantId, { id: crypto.randomUUID(), content: SEO_GEO_TEAM, now: "2026-11-05T00:00:02.000Z" });
        const republish = await client.query("update os.template_version set content = '{}' where template_id = $1", [template.id]).then(() => "updated", (error: Error) => error.message);
        const call = await store.recordAppCall(tenantId, { id: crypto.randomUUID(), appId: "sample-todo", api: "notify", status: 200, at: "2026-11-05T00:00:03.000Z" });
        const forged = await client.query("update os.app_call set status = 403 where id = $1", [call.id]).then(() => "updated", (error: Error) => error.message);

        await client.end();

        expect(update).toMatch(/덧붙이기만 하는 표/);
        expect(rewrite).toMatch(/덧붙이기만 하는 표/);
        expect(republish).toMatch(/덧붙이기만 하는 표/);
        expect(forged).toMatch(/덧붙이기만 하는 표/);
    });

    it("로그는 덧붙이기만 한다. 고치기는 거절된다", async () =>
    {
        const store = await fresh();
        const tenantId = "00000000-0000-4000-8000-0000000000e2";

        await store.ensureTenant({ id: tenantId, name: "가" });

        const appended = await store.appendTenantEvent(tenantId, { kind: "message.posted", topics: ["channel:team:t1"], at: "2026-11-19T00:00:00.000Z" });
        const client = new pg.Client({ connectionString: url });

        await client.connect();

        const retopic = await client.query("update os.tenant_event set topics = '{shell}' where tenant_id = $1 and seq = $2", [tenantId, appended.seq]).then(() => "updated", (error: Error) => error.message);
        const removed = await client.query("delete from os.tenant_event where tenant_id = $1 and seq = $2", [tenantId, appended.seq]).then((result) => result.rowCount, (error: Error) => error.message);

        await client.end();

        expect(retopic).toMatch(/덧붙이기만 하는 표/);
        expect(removed).toBe(1);
        expect(await store.readTenantEvents(tenantId, 0)).toEqual({ events: [], head: 1, reset: true, through: 0 });
    });

    it("이 코드가 모르는 종류만 있는 쪽을 읽어도 커서는 그 끝까지 나아간다", async () =>
    {
        const store = await fresh();
        const tenantId = "00000000-0000-4000-8000-0000000000e3";

        await store.ensureTenant({ id: tenantId, name: "가" });
        await store.appendTenantEvent(tenantId, { kind: "message.posted", topics: ["channel:team:t1"], at: "2026-11-19T00:00:00.000Z" });

        const client = new pg.Client({ connectionString: url });

        // ⚠ 뒤에 더할 종류를 앞선 코드가 읽는 때와 같다. 머리 줄을 올리고 모르는 종류 셋을 넣은 뒤 아는 종류 하나를 덧붙인다
        await client.connect();
        await client.query("update os.tenant_log_head set seq = 4 where tenant_id = $1", [tenantId]);
        await client.query("insert into os.tenant_event (tenant_id, seq, at, kind, topics) select $1, n, now(), 'future.kind', '{shell}' from generate_series(2, 4) as n", [tenantId]);
        await client.end();
        await store.appendTenantEvent(tenantId, { kind: "message.posted", topics: ["channel:team:t1"], at: "2026-11-19T00:00:01.000Z" });

        const unknown = await store.readTenantEvents(tenantId, 1, 2);
        const rest = await store.readTenantEvents(tenantId, unknown.through, 10);

        expect(unknown).toEqual({ events: [], head: 5, reset: false, through: 3 });
        expect(rest.events.map((event) => event.seq)).toEqual([5]);
        expect(rest.through).toBe(5);
    });

    it("「전체」 팀은 표가 지킨다: 삭제하거나 비공개로 바꾸거나 「전체」 칸을 바꾸지 못하고, 조직의 사람을 빼거나 다른 팀으로 옮기지 못하며, 조직을 삭제하면 함께 삭제된다", async () =>
    {
        const store = await fresh();
        const tenantId = "00000000-0000-4000-8000-0000000000e5";
        const person = "00000000-0000-4000-8000-0000000000e6";

        await store.ensureTenant({ id: tenantId, name: "가" });
        await store.ensureMember(tenantId, { userId: person, role: "member", name: "서준" });

        const everyone = (await store.listTeams(tenantId)).find((team) => team.everyone === true);
        const other = await store.createTeam(tenantId, { id: crypto.randomUUID(), name: "디자인", createdAt: "2026-11-06T00:00:00.000Z" });
        const client = new pg.Client({ connectionString: url });

        await client.connect();

        const attempt = (sql: string, values: ReadonlyArray<string>): Promise<string> => client.query(sql, [...values]).then(() => "done", (error: Error) => error.message);
        const removed = await attempt("delete from os.team where id = $1", [everyone?.id ?? ""]);
        const hidden = await attempt("update os.team set visibility = 'private' where id = $1", [everyone?.id ?? ""]);
        const promoted = await attempt("update os.team set everyone = true where id = $1", [other.id]);
        const left = await attempt("delete from os.team_member where team_id = $1 and user_id = $2", [everyone?.id ?? "", person]);
        const moved = await attempt("update os.team_member set team_id = $1 where team_id = $2 and user_id = $3", [other.id, everyone?.id ?? "", person]);
        const dropped = await attempt("delete from os.tenant where id = $1", [tenantId]);
        const { rows } = await client.query("select count(*)::int as count from os.team where tenant_id = $1", [tenantId]);

        await client.end();

        // 마이그레이션의 거절 글이라 옛 말 그대로다(적용한 마이그레이션은 고치지 않는다)
        expect(removed).toMatch(/지우지 못해요/);
        expect(hidden).toMatch(/team_everyone_public/);
        expect(promoted).toMatch(/바꾸지 못해요/);
        expect(left).toMatch(/빼지 못해요/);
        expect(moved).toMatch(/빼지 못해요/);
        expect(dropped).toBe("done");
        expect(rows).toEqual([{ count: 0 }]);
    });

    it("주인 공간의 팀을 삭제하면 그 팀이 공유한 파일의 공유도 함께 삭제되고, 공유받은 프로젝트를 삭제하면 그 공유가 삭제된다", async () =>
    {
        const store = await fresh();
        const tenantId = "00000000-0000-4000-8000-0000000000e2";
        const person = "00000000-0000-4000-8000-0000000000e3";
        const now = "2026-11-06T00:00:00.000Z";

        await store.ensureTenant({ id: tenantId, name: "가" });
        await store.ensureMember(tenantId, { userId: person, role: "member", name: "서준" });

        const design = await store.createTeam(tenantId, { id: crypto.randomUUID(), name: "디자인", createdAt: now });
        const planning = await store.createTeam(tenantId, { id: crypto.randomUUID(), name: "기획", createdAt: now });
        const project = await store.createProject(tenantId, { id: crypto.randomUUID(), name: "캠페인", createdAt: now, createdBy: person, pinned: false, coordinator: await coordinatorIn(store, tenantId) });
        const space = async (scope: Parameters<typeof store.ensureSpace>[1]["scope"]): Promise<string> => (await store.ensureSpace(tenantId, { id: crypto.randomUUID(), scope, createdAt: now }))?.id ?? "";
        const owner = await space({ kind: "team", teamId: design.id });
        const kept = await space({ kind: "team", teamId: planning.id });
        const target = await space({ kind: "project", projectId: project?.id ?? "" });
        const write = async (spaceId: string, path: string): Promise<string> =>
        {
            const written = await store.writeDriveFile(tenantId, spaceId, { id: crypto.randomUUID(), fileId: crypto.randomUUID(), path, blob: { key: `drive/${tenantId}/${spaceId}/f/${crypto.randomUUID()}`, size: 3, sha256: "b".repeat(64), mediaType: "text/markdown" }, author: { type: "user_actor", userId: person }, now });

            return typeof written === "object" ? written.fileId : "";
        };
        const shared = await write(owner, "D.md");
        const plan = await write(kept, "계획.md");

        await store.shareDriveFile(tenantId, { id: crypto.randomUUID(), spaceId: owner, fileId: shared, targetSpaceId: target, access: "view", sharedBy: person, now });
        await store.shareDriveFile(tenantId, { id: crypto.randomUUID(), spaceId: kept, fileId: plan, targetSpaceId: target, access: "edit", sharedBy: person, now });

        const client = new pg.Client({ connectionString: url });
        const count = async (): Promise<number> => (await client.query<{ n: number }>("select count(*)::integer as n from os.drive_share where tenant_id = $1", [tenantId])).rows[0]?.n ?? -1;

        await client.connect();
        await client.query("delete from os.team where id = $1", [design.id]);

        const afterOwner = await count();

        await client.query("delete from os.project where id = $1", [project?.id]);

        const afterTarget = await count();

        await client.end();

        expect(afterOwner).toBe(1);
        expect(afterTarget).toBe(0);
        expect(await store.listFileShares(tenantId, plan)).toEqual([]);
    });
});
