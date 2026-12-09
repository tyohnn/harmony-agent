import { readFileSync } from "node:fs";
import { join } from "node:path";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { coordinatorIn, projectIn } from "@os-playground/agents/contract";

import { migrationsBefore } from "./migrations-before";
import { postgresStore, type PostgresStore } from "./postgres-store";

/**
 * 마이그레이션 `20261123002000_plan_items_to_tasks.sql` 의 옮기는 몸(「옮기기 시작」 ~ 「옮기기 끝」)을 다시 실행해 잰다(2026-11-23).
 * 1단계(2026-11-20)에서 미룬 통합 시험이다. 파일 DB 는 같은 규칙을 `packages/agents` 의 `plan-legacy.test.ts` 가 잰다.
 *
 * ⚠ 계획 줄의 표는 `20261124001000_drop_old_tables.sql` 이 지웠다. 그래서 그 서버에 새 DB 를 하나 세워 그 파일 앞까지의 마이그레이션을 적용하고,
 *   계획 줄을 표에 바로 심은 뒤 몸을 다시 실행한다. 마이그레이션 전의 줄을 옮기는 것과 같다(`postgres-drop-teams.test.ts` 와 같은 꼴).
 * ⚠ `DATABASE_URL` 이 있을 때만 실행된다. 장면마다 새 조직을 세우고, 세운 DB 는 끝나면 지운다.
 */
const url = process.env["DATABASE_URL"];
const opened: Array<PostgresStore> = [];
const MIGRATIONS = join(import.meta.dirname, "../../../supabase/migrations");
const STUB = join(import.meta.dirname, "../../../supabase/local/supabase-stub.sql");
const MIGRATION = join(MIGRATIONS, "20261123002000_plan_items_to_tasks.sql");
const DROP = "20261124001000_drop_old_tables.sql";
const scratchName = `os_plan_tasks_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;

/** 같은 서버의 다른 DB 주소 */
const databaseUrl = (name: string): string =>
{
    const parsed = new URL(url ?? "");

    parsed.pathname = `/${name}`;

    return parsed.toString();
};

/** 계획 줄의 표를 지우기 전까지 적용한 DB. 장면마다 이 DB 에 붙는다 */
const scratchUrl = (): string => databaseUrl(scratchName);

beforeAll(async () =>
{
    if (url === undefined)
    {
        return;
    }

    const admin = new pg.Client({ connectionString: databaseUrl("postgres") });

    await admin.connect();
    await admin.query(`create database ${scratchName}`);
    await admin.end();

    const scratch = new pg.Client({ connectionString: scratchUrl() });

    await scratch.connect();

    try
    {
        await scratch.query(readFileSync(STUB, "utf8"));

        for (const file of migrationsBefore(MIGRATIONS, DROP))
        {
            await scratch.query(readFileSync(join(MIGRATIONS, file), "utf8"));
        }
    }
    finally
    {
        await scratch.end();
    }
}, 120_000);

afterAll(async () =>
{
    await Promise.all(opened.map((store) => store.close()));

    if (url === undefined)
    {
        return;
    }

    const admin = new pg.Client({ connectionString: databaseUrl("postgres") });

    await admin.connect();
    await admin.query(`drop database if exists ${scratchName} with (force)`);
    await admin.end();
});

/** 작업 줄의 옛 칸 `thread_id`. 지금 저장소 코드는 그 칸을 읽지 않아(`20261209002000` 이 지웠다) 붓던 DB 에서 바로 읽는다 */
const threadIds = async (client: pg.Client, tenant: string): Promise<ReadonlyMap<string, string | null>> =>
    new Map((await client.query<{ id: string; thread_id: string | null }>("select id, thread_id from os.task where tenant_id = $1", [tenant])).rows.map((row) => [row.id, row.thread_id]));

/** 마이그레이션의 옮기는 몸. 표시 사이의 글이다 */
const body = (): string =>
{
    const text = readFileSync(MIGRATION, "utf8");
    const start = text.indexOf("-- 옮기기 시작");
    const end = text.indexOf("-- 옮기기 끝");

    if (start < 0 || end < start)
    {
        throw new Error("마이그레이션에 옮기기 표시가 없어요");
    }

    return text.slice(start, end);
};

const at = (minute: number): string => `2026-11-06T03:${String(minute).padStart(2, "0")}:00.000Z`;
const id = (): string => crypto.randomUUID();

describe.skipIf(url === undefined)("Postgres 의 마이그레이션 20261123002000", () =>
{
    it("프로젝트의 계획 줄은 뿌리 작업으로 옮겨진다", async () =>
    {
        const store = postgresStore(scratchUrl());
        const client = new pg.Client({ connectionString: scratchUrl() });

        opened.push(store);
        await client.connect();

        const tenant = id();

        await store.ensureTenant({ id: tenant, name: "계획을 쓰던 조직" }, at(0));

        const project = await projectIn(store, tenant, "가을 캠페인");
        const maker = project.createdBy;
        const lead = await coordinatorIn(store, tenant, "리서처");
        const thread = (await store.addChannelMessage(tenant, { id: id(), channel: { kind: "project", projectId: project.id }, author: { type: "user", userId: maker }, text: "카피를 써 줘", at: at(0) }))?.id ?? "";
        const rows = {
            pending: id(),
            working: id(),
            ownerless: id(),
            completed: id(),
        };
        const plan = (row: string, title: string, status: string, ordinal: number, owner: string | null, threadId: string | null): Promise<unknown> =>
            client.query(
                `insert into os.plan_item (id, tenant_id, project_id, title, status, owner_agent_instance_id, thread_id, ordinal, updated_by_user_id, updated_by_agent_instance_id, created_at, updated_at)
                 values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
                [row, tenant, project.id, title, status, owner, threadId, ordinal, owner === null ? maker : null, owner, at(ordinal), at(ordinal + 10)],
            );

        await plan(rows.pending, "자료 모으기", "pending", 1, null, null);
        await plan(rows.working, "카피 쓰기", "in_progress", 2, lead.instanceId, thread);
        await plan(rows.ownerless, "맡은 이 없이 하던 일", "in_progress", 3, null, null);
        await plan(rows.completed, "시안 고르기", "completed", 4, lead.instanceId, null);

        await client.query(body());
        // ⚠ 두 번 실행해도 하나씩만 선다
        await client.query(body());

        const threads = await threadIds(client, tenant);

        await client.end();

        const tasks = await store.listTasks(tenant, { projectId: project.id });

        expect(tasks.map((task) => [task.id, task.title, task.status, task.depth, task.assignee ?? null, threads.get(task.id) ?? null])).toEqual([
            [rows.pending, "자료 모으기", "todo", 1, null, null],
            [rows.working, "카피 쓰기", "in_progress", 1, { type: "instance", instanceId: lead.instanceId }, thread],
            [rows.ownerless, "맡은 이 없이 하던 일", "todo", 1, null, null],
            [rows.completed, "시안 고르기", "done", 1, { type: "instance", instanceId: lead.instanceId }, null],
        ]);
        expect(tasks[0]).toMatchObject({ projectId: project.id, brief: "", needs: [], ordinal: 1, revision: 1, createdBy: { type: "user", userId: maker }, createdAt: at(1), updatedAt: at(11) });
        expect(tasks[1]?.createdBy).toEqual({ type: "instance", instanceId: lead.instanceId });
    });

    it("짝지은 스레드는 같은 조직 · 같은 프로젝트의 채널 메시지일 때만 옮기고, 한 스레드를 가리키는 줄이 여럿이면 먼저 만든 하나만 남긴다", async () =>
    {
        const store = postgresStore(scratchUrl());
        const client = new pg.Client({ connectionString: scratchUrl() });

        opened.push(store);
        await client.connect();

        const tenant = id();
        const stranger = id();

        await store.ensureTenant({ id: tenant, name: "스레드를 짝짓던 조직" }, at(0));
        await store.ensureTenant({ id: stranger, name: "남의 조직" }, at(0));

        const project = await projectIn(store, tenant, "가을 캠페인");
        const other = await projectIn(store, tenant, "겨울 캠페인");
        const foreign = await projectIn(store, stranger, "남의 캠페인");
        const message = async (tenantId: string, projectId: string, author: string): Promise<string> =>
            (await store.addChannelMessage(tenantId, { id: id(), channel: { kind: "project", projectId }, author: { type: "user", userId: author }, text: "스레드", at: at(0) }))?.id ?? "";
        const own = await message(tenant, project.id, project.createdBy);
        const elsewhere = await message(tenant, other.id, other.createdBy);
        const theirs = await message(stranger, foreign.id, foreign.createdBy);
        const rows = { first: id(), second: id(), elsewhere: id(), theirs: id(), gone: id() };
        const plan = (row: string, threadId: string, minute: number): Promise<unknown> =>
            client.query(
                `insert into os.plan_item (id, tenant_id, project_id, title, status, thread_id, ordinal, updated_by_user_id, created_at, updated_at)
                 values ($1, $2, $3, $4, 'pending', $5, $6, $7, $8, $8)`,
                [row, tenant, project.id, `줄 ${minute}`, threadId, minute, project.createdBy, at(minute)],
            );

        await plan(rows.first, own, 1);
        await plan(rows.second, own, 2);
        await plan(rows.elsewhere, elsewhere, 3);
        await plan(rows.theirs, theirs, 4);
        await plan(rows.gone, id(), 5);
        await client.query(body());

        const threads = await threadIds(client, tenant);

        await client.end();

        const tasks = await store.listTasks(tenant, { projectId: project.id });

        expect(tasks.map((task) => [task.id, threads.get(task.id) ?? null])).toEqual([[rows.first, own], [rows.second, null], [rows.elsewhere, null], [rows.theirs, null], [rows.gone, null]]);
    });
});
