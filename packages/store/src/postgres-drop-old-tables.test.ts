import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";

import { projectIn } from "@os-playground/agents/contract";

import { postgresStore, type PostgresStore } from "./postgres-store";

/**
 * 옛 표 셋(계획 줄 `plan_item` · 붙이기 `attachment` · 옛 동의 `app_grant`)을 지우는 마이그레이션(2026-11-24, `20261124001000_drop_old_tables.sql`).
 * `DATABASE_URL` 이 있을 때만 실행된다.
 *
 * 앞의 하나는 마이그레이션을 모두 적용한 그 DB(빈 DB 에 처음부터 적용한 것)에서 세 표가 없는지 잰다. 뒤의 하나는 그 서버에 새 DB 를 하나 세워
 * 이 파일 앞까지의 마이그레이션을 적용하고 세 표에 옛 줄을 SQL 로 심은 뒤 이 파일을 적용해, 줄이 있어도 지워지고 새 표의 줄은 그대로인지 잰다.
 * 적용한 뒤에는 표가 없어 옛 줄을 심을 수 없기 때문이다(`postgres-drop-teams.test.ts` 와 같은 꼴).
 *
 * ⚠ 세운 DB 는 끝나면 지운다.
 */
const url = process.env["DATABASE_URL"];
const opened: Array<PostgresStore> = [];
const at = "2026-11-24T01:00:00.000Z";
const MIGRATIONS = join(import.meta.dirname, "../../../supabase/migrations");
const STUB = join(import.meta.dirname, "../../../supabase/local/supabase-stub.sql");
const DROP = "20261124001000_drop_old_tables.sql";
const OLD_TABLES = ["app_grant", "attachment", "plan_item"];

afterAll(async () =>
{
    await Promise.all(opened.map((store) => store.close()));
});

const connect = async (connectionString: string | undefined): Promise<pg.Client> =>
{
    const client = new pg.Client({ connectionString });

    await client.connect();

    return client;
};

/** 같은 서버의 다른 DB 주소 */
const databaseUrl = (name: string): string =>
{
    const parsed = new URL(url ?? "");

    parsed.pathname = `/${name}`;

    return parsed.toString();
};

const tablesIn = async (client: pg.Client): Promise<Array<string>> =>
    (await client.query<{ name: string }>("select table_name as name from information_schema.tables where table_schema = 'os' and table_name = any($1::text[]) order by 1", [OLD_TABLES])).rows.map((row) => row.name);

describe.skipIf(url === undefined)("Postgres 에서 옛 표 셋을 지운 뒤", () =>
{
    it("계획 줄 · 붙이기 · 옛 동의의 표는 없다 — 코드가 더 읽고 쓰지 않게 한 뒤(2026-11-11 · 2026-11-18 · 2026-11-23) 둘째 마이그레이션이 지웠다", async () =>
    {
        const client = await connect(url);

        try
        {
            expect(await tablesIn(client)).toEqual([]);
        }
        finally
        {
            await client.end();
        }
    });

    it("세 표에 옛 줄이 있어도 마이그레이션은 표와 줄을 지운다. 그 뒤의 표(뿌리 작업 · 사람마다의 동의)의 줄은 그대로 읽힌다 — 옛 동의는 사람마다로 옮기지 않고 버린다", async () =>
    {
        const name = `os_drop_old_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
        const admin = await connect(databaseUrl("postgres"));

        await admin.query(`create database ${name}`);

        try
        {
            const scratch = await connect(databaseUrl(name));
            const store = postgresStore(databaseUrl(name));

            opened.push(store);

            try
            {
                await scratch.query(readFileSync(STUB, "utf8"));

                for (const file of readdirSync(MIGRATIONS).filter((each) => each.endsWith(".sql") && each < DROP).sort())
                {
                    await scratch.query(readFileSync(join(MIGRATIONS, file), "utf8"));
                }

                const tenantId = crypto.randomUUID();

                await store.ensureTenant({ id: tenantId, name: "가" }, at);

                const project = await projectIn(store, tenantId, "가을 캠페인");
                const person = project.createdBy;
                const task = await store.createTask(tenantId, { id: crypto.randomUUID(), projectId: project.id, title: "카피 쓰기", createdBy: { type: "user", userId: person }, now: at });

                await store.saveAppGrant(tenantId, { userId: person, appId: "slack", permissions: ["conversation.read"], now: at });

                // 옛 줄은 포트가 더 쓰지 않아 SQL 로 심는다
                await scratch.query(
                    "insert into os.plan_item (id, tenant_id, project_id, title, status, ordinal, updated_by_user_id, created_at, updated_at) values ($1, $2, $3, '옛 계획', 'pending', 0, $4, now(), now())",
                    [crypto.randomUUID(), tenantId, project.id, person],
                );
                await scratch.query("insert into os.attachment (tenant_id, project_id, app_id, attached_by, attached_at) values ($1, $2, 'slack', $3, now())", [tenantId, project.id, person]);
                await scratch.query("insert into os.app_grant (tenant_id, app_id, permissions, granted_at, updated_at) values ($1, 'slack', '{conversation.read}', now(), now())", [tenantId]);

                expect(await tablesIn(scratch)).toEqual(OLD_TABLES);

                await scratch.query(readFileSync(join(MIGRATIONS, DROP), "utf8"));

                expect(await tablesIn(scratch)).toEqual([]);
                expect((await store.listTasks(tenantId, { projectId: project.id })).map((row) => row.id)).toEqual([task?.id]);
                expect(await store.getAppGrant(tenantId, person, "slack")).toMatchObject({ appId: "slack", permissions: ["conversation.read"] });
            }
            finally
            {
                await store.close();
                opened.splice(opened.indexOf(store), 1);
                await scratch.end();
            }
        }
        finally
        {
            await admin.query(`drop database if exists ${name} with (force)`);
            await admin.end();
        }
    }, 120_000);
});
