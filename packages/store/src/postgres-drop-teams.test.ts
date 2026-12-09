import { readFileSync } from "node:fs";
import { join } from "node:path";

import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";

import { harmonyConfig, type DriveBlob } from "@os-playground/agents";

import { migrationsBefore } from "./migrations-before";
import { postgresStore, type PostgresStore } from "./postgres-store";

/**
 * 팀을 지우는 마이그레이션(2026-11-23, `20261123001000_drop_teams.sql`, 팀 걷기의 2단계). `DATABASE_URL` 이 있을 때만 실행된다.
 *
 * 앞의 셋은 마이그레이션을 모두 적용한 그 DB 에서 표 · 칸 · 함수가 없고 제약이 팀을 거절하는지 잰다. 마지막 하나는 그 서버에 새 DB 를 하나 세워
 * 이 파일 앞까지의 마이그레이션을 적용하고 팀의 옛 줄을 SQL 로 심은 뒤 이 파일을 적용해, 팀의 줄이 지워지고 프로젝트의 것은 그대로 읽히는지 잰다.
 * 적용한 뒤에는 팀의 표가 없어 옛 줄을 심을 수 없기 때문이다.
 *
 * ⚠ 앞의 셋은 테넌트를 통째로 비운다. 다른 일에 쓰는 DB 를 가리키지 않는다. 마지막 하나가 세운 DB 는 끝나면 지운다.
 */
const url = process.env["DATABASE_URL"];
const opened: Array<PostgresStore> = [];
const at = "2026-11-23T01:00:00.000Z";
const MIGRATIONS = join(import.meta.dirname, "../../../supabase/migrations");
const STUB = join(import.meta.dirname, "../../../supabase/local/supabase-stub.sql");
const DROP = "20261123001000_drop_teams.sql";
/** 팀을 지운 뒤 차례로 적용되는 계획 줄 옮기기(2026-11-23, 프로젝트 보드 2단계). 두 마이그레이션이 차례대로 맞물리는지 함께 잰다 */
const PLAN_TO_TASKS = "20261123002000_plan_items_to_tasks.sql";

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

const count = async (client: pg.Client, text: string, values: ReadonlyArray<unknown> = []): Promise<number> =>
    (await client.query<{ n: number }>(`select count(*)::integer as n from (${text}) q`, [...values])).rows[0]?.n ?? -1;

const blob = (key: string, digit: string = "a"): DriveBlob => ({ key, size: 3, sha256: digit.repeat(64), mediaType: "text/markdown" });

/** 같은 서버의 다른 DB 주소 */
const databaseUrl = (name: string): string =>
{
    const parsed = new URL(url ?? "");

    parsed.pathname = `/${name}`;

    return parsed.toString();
};

describe.skipIf(url === undefined)("Postgres 에서 팀을 지운 뒤", () =>
{
    it("팀의 표 · 칸 · 함수는 없다 — 1단계에서 코드가 더 읽고 쓰지 않게 한 뒤 2단계 마이그레이션이 지웠다", async () =>
    {
        const client = await connect(url);

        try
        {
            const tables = (await client.query<{ name: string }>(
                "select table_name as name from information_schema.tables where table_schema = 'os' and table_name in ('team', 'team_member', 'project_team', 'team_template', 'template', 'template_version')",
            )).rows;
            const columns = (await client.query<{ name: string }>(
                "select table_name || '.' || column_name as name from information_schema.columns where table_schema = 'os' and column_name like '%team%'",
            )).rows;
            const functions = (await client.query<{ name: string }>(
                "select proname as name from pg_proc where pronamespace = 'os'::regnamespace and (proname like '%team%' or prosrc like '%team_id%')",
            )).rows;

            expect({ tables, columns, functions }).toEqual({ tables: [], columns: [], functions: [] });
        }
        finally
        {
            await client.end();
        }
    });

    it("드라이브의 공간 종류는 org · project · agent · dm 넷이고 팀 공간과 팀 채널 자리는 검사 제약이 거절한다 — 코드의 SpaceScope · toggleSeatKey 와 짝이다", async () =>
    {
        const client = await connect(url);
        const tenantId = crypto.randomUUID();

        try
        {
            await client.query("truncate os.tenant cascade");
            await client.query("insert into os.tenant (id, name, created_at) values ($1, '가', now())", [tenantId]);

            await expect(client.query("insert into os.drive_space (id, tenant_id, kind, created_at) values ($1, $2, 'team', now())", [crypto.randomUUID(), tenantId])).rejects.toThrow(/drive_space(_kind)?_check/);
            await expect(client.query("insert into os.drive_space (id, tenant_id, kind, created_at) values ($1, $2, 'project', now())", [crypto.randomUUID(), tenantId])).rejects.toThrow("drive_space_check");
            await expect(client.query("insert into os.turned_off (tenant_id, seat, kind, item_id, created_at) values ($1, $2, 'app', 'slack', now())", [tenantId, `team:${crypto.randomUUID()}`])).rejects.toThrow("turned_off_seat_check");
            await client.query("insert into os.drive_space (id, tenant_id, kind, created_at) values ($1, $2, 'org', now())", [crypto.randomUUID(), tenantId]);
        }
        finally
        {
            await client.end();
        }
    });

    it("채널 메시지는 늘 프로젝트의 것이다 — 「팀이거나 프로젝트」이던 자리를 비운 줄은 거절한다(계획 줄의 표는 20261124001000 이 지웠다)", async () =>
    {
        const client = await connect(url);

        try
        {
            const nullable = (await client.query<{ name: string }>(
                "select table_name as name from information_schema.columns where table_schema = 'os' and table_name = 'channel_message' and column_name = 'project_id' and is_nullable = 'NO' order by 1",
            )).rows.map((row) => row.name);

            expect(nullable).toEqual(["channel_message"]);
        }
        finally
        {
            await client.end();
        }
    });

    it("마이그레이션은 팀의 줄을 지우고 팀 공간의 바이트를 지울 대기열에 남긴다. 프로젝트의 채널 · 계획 · 드라이브는 그대로 읽히고, 그 뒤의 계획 줄 옮기기가 프로젝트의 계획만 뿌리 작업으로 옮긴다 — 지금 쓰는 사람이 없어 옮기지 않고 지운다", async () =>
    {
        const name = `os_drop_teams_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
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

                for (const file of migrationsBefore(MIGRATIONS, DROP))
                {
                    await scratch.query(readFileSync(join(MIGRATIONS, file), "utf8"));
                }

                // 조직 · 사람 · 하모니 · 프로젝트와 그 채널 · 계획 · 공간은 포트로 세운다
                const tenantId = crypto.randomUUID();

                await store.ensureTenant({ id: tenantId, name: "가" }, at);

                const person = (await store.ensureMember(tenantId, { userId: crypto.randomUUID(), role: "owner", name: "주인" }, at)).userId;
                // ⚠ 하모니는 SQL 로 심는다. 지금의 포트는 이 시점보다 뒤의 칸(`managed`, 20261124000000)에 쓴다
                const definitionId = crypto.randomUUID();
                const memory = await store.createMemoryStore(tenantId, { id: crypto.randomUUID(), name: "하모니", createdAt: at });
                const harmony = crypto.randomUUID();

                await scratch.query("insert into os.agent (id, tenant_id, version, created_at, updated_at) values ($1, $2, 1, $3, $3)", [definitionId, tenantId, at]);
                await scratch.query("insert into os.agent_version (agent_id, tenant_id, version, config, created_at) values ($1, $2, 1, $3, $4)", [definitionId, tenantId, JSON.stringify(harmonyConfig()), at]);
                await scratch.query(
                    "insert into os.agent_instance (id, tenant_id, agent_id, name, home, memory_store_id, hired_at) values ($1, $2, $3, '하모니', '/homes/하모니', $4, $5)",
                    [harmony, tenantId, definitionId, memory.id, at],
                );
                const project = await store.createProject(tenantId, { id: crypto.randomUUID(), name: "가을 캠페인", createdAt: at, createdBy: person, pinned: false, coordinator: { type: "instance", instanceId: harmony } });
                const channel = { kind: "project", projectId: project?.id ?? "" } as const;
                const said = await store.addChannelMessage(tenantId, { id: crypto.randomUUID(), channel, author: { type: "user", userId: person }, text: "프로젝트의 말", at });
                // ⚠ 계획 줄은 포트가 더 쓰지 않아(2026-11-23 에 보드로 옮겼다) SQL 로 심는다. 짝지은 스레드는 프로젝트의 말이다
                const plan = { id: crypto.randomUUID() };

                await scratch.query(
                    "insert into os.plan_item (id, tenant_id, project_id, title, status, thread_id, ordinal, updated_by_user_id, created_at, updated_at) values ($1, $2, $3, '카피 쓰기', 'pending', $4, 0, $5, now(), now())",
                    [plan.id, tenantId, project?.id, said?.id, person],
                );
                const projectSpace = await store.ensureSpace(tenantId, { id: crypto.randomUUID(), scope: { kind: "project", projectId: project?.id ?? "" }, createdAt: at });
                const projectKey = `drive/${tenantId}/${projectSpace?.id ?? ""}/f1/v1`;

                await store.writeDriveFile(tenantId, projectSpace?.id ?? "", { id: crypto.randomUUID(), fileId: crypto.randomUUID(), path: "브리프.md", blob: blob(projectKey), author: { type: "user_actor", userId: person }, now: at });

                // 팀의 옛 줄은 포트가 더 쓰지 않아 SQL 로 심는다. 팀 공간의 파일은 버전 둘(지운 버전 하나)이다
                const teamId = crypto.randomUUID();
                const teamSpace = crypto.randomUUID();
                const teamKeys = [`drive/${tenantId}/${teamSpace}/f2/v1`, `drive/${tenantId}/${teamSpace}/f2/v2`];
                const teamRoot = crypto.randomUUID();

                await scratch.query("insert into os.team (id, tenant_id, name, slug, created_at) values ($1, $2, '마케팅', '마케팅', now())", [teamId, tenantId]);
                await scratch.query("insert into os.team_member (team_id, tenant_id, user_id, joined_at) values ($1, $2, $3, now())", [teamId, tenantId, person]);
                await scratch.query("insert into os.project_team (project_id, team_id, tenant_id, ordinal, joined_at) values ($1, $2, $3, 0, now())", [project?.id, teamId, tenantId]);
                await scratch.query("update os.project set origin_team_id = $2 where id = $1", [project?.id, teamId]);
                await scratch.query("insert into os.drive_space (id, tenant_id, kind, team_id, created_at) values ($1, $2, 'team', $3, now())", [teamSpace, tenantId, teamId]);
                await store.writeDriveFile(tenantId, teamSpace, { id: crypto.randomUUID(), fileId: crypto.randomUUID(), path: "팀.md", blob: blob(teamKeys[0] ?? ""), author: { type: "user_actor", userId: person }, now: at });
                await store.writeDriveFile(tenantId, teamSpace, { id: crypto.randomUUID(), fileId: crypto.randomUUID(), path: "팀.md", blob: blob(teamKeys[1] ?? "", "b"), author: { type: "user_actor", userId: person }, now: "2026-11-23T02:00:00.000Z" });
                await scratch.query("insert into os.channel_message (id, tenant_id, team_id, author_user_id, text, at) values ($1, $2, $3, $4, '팀의 말', now())", [teamRoot, tenantId, teamId, person]);
                await scratch.query("insert into os.thread_closure (message_id, tenant_id, at, by_user_id, result) values ($1, $2, now(), $3, '끝')", [teamRoot, tenantId, person]);
                await scratch.query(
                    "insert into os.plan_item (id, tenant_id, team_id, title, status, ordinal, updated_by_user_id, created_at, updated_at) values ($1, $2, $3, '팀 일', 'pending', 0, $4, now(), now())",
                    [crypto.randomUUID(), tenantId, teamId, person],
                );
                await scratch.query("insert into os.turned_off (tenant_id, seat, kind, item_id, created_at) values ($1, $2, 'app', 'slack', now())", [tenantId, `team:${teamId}`]);
                await scratch.query("insert into os.permission_rule (tenant_id, seat, user_id, tool_name, created_at) values ($1, $2, $3, 'Bash', now())", [tenantId, `${harmony}/team:${teamId}`, person]);

                // 팀 채널의 세션(머리의 채널이 팀 · 뿌리가 팀 채널의 메시지)은 1단계가 지웠어도 그 뒤 생긴 줄이 있으면 메시지를 막으므로 다시 지운다
                const header = (key?: string) => ({ kind: "header", version: 1, prompt: "정리해 줘", model: "m", recordedAt: at, sdkVersion: "0", ...(key === undefined ? {} : { channel: { key } }) }) as const;
                const teamChannel = await store.createSession({ id: crypto.randomUUID(), tenantId, header: header(`team:${teamId}`), instanceId: harmony, createdAt: at });
                const teamThread = await store.createSession({ id: crypto.randomUUID(), tenantId, header: header(), instanceId: harmony, createdAt: at });
                const projectThread = await store.createSession({ id: crypto.randomUUID(), tenantId, header: header(), instanceId: harmony, createdAt: at });

                // ⚠ 뿌리 메시지의 칸은 지금 저장소 코드가 쓰지 않아(`20261209002000` 이 지웠다) SQL 로 심는다
                await scratch.query("update os.session set thread_id = $2 where id = $1", [teamThread.id, teamRoot]);
                await scratch.query("update os.session set thread_id = $2 where id = $1", [projectThread.id, said?.id]);

                await scratch.query(readFileSync(join(MIGRATIONS, DROP), "utf8"));

                const swept = (await scratch.query<{ key: string }>("select key from os.byte_sweep where tenant_id = $1 order by key", [tenantId])).rows.map((row) => row.key);
                const left = await Promise.all([
                    count(scratch, "select 1 from os.drive_space where id = $1", [teamSpace]),
                    count(scratch, "select 1 from os.drive_file_version where space_id = $1", [teamSpace]),
                    count(scratch, "select 1 from os.channel_message where id = $1", [teamRoot]),
                    count(scratch, "select 1 from os.thread_closure where message_id = $1", [teamRoot]),
                    count(scratch, "select 1 from os.plan_item where tenant_id = $1 and title = '팀 일'", [tenantId]),
                    count(scratch, "select 1 from os.turned_off where tenant_id = $1", [tenantId]),
                    count(scratch, "select 1 from os.permission_rule where tenant_id = $1", [tenantId]),
                    count(scratch, "select 1 from os.session where id = any($1::uuid[])", [[teamChannel.id, teamThread.id]]),
                ]);

                expect(swept).toEqual([...teamKeys].sort());
                expect(left).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
                expect((await scratch.query<{ thread_id: string | null }>("select thread_id from os.session where id = $1", [projectThread.id])).rows[0]?.thread_id).toBe(said?.id);
                expect((await store.listChannelMessages(tenantId, channel)).map((row) => row.id)).toEqual([said?.id]);
                expect((await scratch.query<{ id: string }>("select id from os.plan_item where tenant_id = $1 and project_id = $2", [tenantId, project?.id])).rows.map((row) => row.id)).toEqual([plan.id]);
                expect((await store.listDriveFiles(tenantId, projectSpace?.id ?? "")).map((row) => row.path)).toEqual(["브리프.md"]);
                expect(await store.getProject(tenantId, project?.id ?? "")).toMatchObject({ name: "가을 캠페인" });

                // 그다음 차례의 계획 줄 옮기기: 팀의 줄이 지워진 뒤라 프로젝트의 줄만 뿌리 작업이 된다
                await scratch.query(readFileSync(join(MIGRATIONS, PLAN_TO_TASKS), "utf8"));

                expect((await store.listTasks(tenantId, { projectId: project?.id ?? "" })).map((task) => [task.id, task.title, task.status])).toEqual([[plan.id, "카피 쓰기", "todo"]]);
                expect((await scratch.query<{ thread_id: string | null }>("select thread_id from os.task where id = $1", [plan.id])).rows[0]?.thread_id).toBe(said?.id);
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
