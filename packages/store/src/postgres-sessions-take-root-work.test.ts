import { readFileSync } from "node:fs";
import { join } from "node:path";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { coordinatorIn, projectIn } from "@os-playground/agents/contract";
import type { RecordingHeader } from "@os-playground/session";

import { migrationsBefore } from "./migrations-before";
import { postgresStore, type PostgresStore } from "./postgres-store";

/**
 * 마이그레이션 `20261209001000_sessions_take_root_work.sql` 의 옮기는 몸(「옮기기 시작」 ~ 「옮기기 끝」)을 다시 실행해 잰다(2026-12-09).
 * 파일 DB 는 같은 규칙을 `packages/agents` 의 `session-legacy.test.ts` 가 잰다.
 *
 * ⚠ 옛 칸(세션 · 작업의 `thread_id` · `os.thread_closure`)은 `20261209002000_drop_root_threads.sql` 이 지웠다. 그래서 그 서버에 새 DB 를 하나 세워
 *   그 파일 앞까지의 마이그레이션을 적용하고, 지금 저장소 코드가 쓰지 않는 옛 칸은 SQL 로 심은 뒤 몸을 실행한다(`postgres-plan-tasks.test.ts` 와 같은 꼴).
 *   양쪽 쓰기 전의 줄처럼 세션의 새 칸은 비운 채로 심는다.
 * ⚠ `DATABASE_URL` 이 있을 때만 실행된다. 장면마다 새 조직을 세우고, 세운 DB 는 끝나면 지운다.
 */
const url = process.env["DATABASE_URL"];
const opened: Array<PostgresStore> = [];
const MIGRATIONS = join(import.meta.dirname, "../../../supabase/migrations");
const STUB = join(import.meta.dirname, "../../../supabase/local/supabase-stub.sql");
const MIGRATION = join(MIGRATIONS, "20261209001000_sessions_take_root_work.sql");
const DROP = "20261209002000_drop_root_threads.sql";
const scratchName = `os_root_work_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;

/** 같은 서버의 다른 DB 주소 */
const databaseUrl = (name: string): string =>
{
    const parsed = new URL(url ?? "");

    parsed.pathname = `/${name}`;

    return parsed.toString();
};

/** 옛 칸을 지우기 전까지 적용한 DB */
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

const at = (minute: number): string => `2026-12-01T03:${String(minute).padStart(2, "0")}:00.000Z`;
const id = (): string => crypto.randomUUID();
const header = (prompt: string): RecordingHeader => ({ kind: "header", version: 1, prompt, model: "claude-opus-5-5", recordedAt: at(0), sdkVersion: "0.3.318", mode: "replay" });

/** 옛 DB 에 SQL 한 문장을 실행한다. 지금 저장소 코드가 쓰지 않는 옛 칸을 심고 옮기는 몸을 실행할 때 쓴다 */
const sql = async (text: string, values: ReadonlyArray<unknown> = []): Promise<void> =>
{
    const client = new pg.Client({ connectionString: scratchUrl() });

    await client.connect();

    try
    {
        await client.query(text, [...values]);
    }
    finally
    {
        await client.end();
    }
};

const run = (): Promise<void> => sql(body());

/** 세션 · 작업을 뿌리 메시지 아래에 둔다(옛 칸) */
const underRoot = (table: "session" | "task", rowId: string, rootId: string): Promise<void> => sql(`update os.${table} set thread_id = $2 where id = $1`, [rowId, rootId]);

describe.skipIf(url === undefined)("Postgres 의 마이그레이션 20261209001000", () =>
{
    it("옮기기: 끝난 스레드의 세션은 모두 끝남이 되고 끝낸 이 · 때 · 결과를 그대로 가지며, 작업 스레드의 세션은 그 작업을 가리키고, 프로젝트가 비어 있던 스레드 세션은 뿌리의 프로젝트와 맡긴 멘션을 뺀 뿌리 글의 첫 줄을 제목으로 받는다. 두 번 실행해도 결과가 같다", async () =>
    {
        const store = postgresStore(scratchUrl());

        opened.push(store);

        const tenant = id();

        await store.ensureTenant({ id: tenant, name: "스레드를 쓰던 조직" }, at(0));

        const project = await projectIn(store, tenant, "가을 캠페인");
        const copy = await coordinatorIn(store, tenant, "카피");
        const design = await coordinatorIn(store, tenant, "디자인");
        const root = async (text: string): Promise<string> =>
            (await store.addChannelMessage(tenant, { id: id(), channel: { kind: "project", projectId: project.id }, author: { type: "user", userId: project.createdBy }, text, at: at(1) }))?.id ?? "";
        const worked = await root("@카피 가을 카피 세 줄\n자세히는 이래요");
        const plain = await root("시안을 봐 줘");
        const session = async (threadId: string, instanceId: string, extra: { readonly projectId?: string; readonly title?: string; readonly minute?: number } = {}): Promise<string> =>
        {
            const row = (await store.createSession({ id: id(), tenantId: tenant, header: header("일해 줘"), createdAt: at(extra.minute ?? 2), instanceId, ...(extra.projectId === undefined ? {} : { projectId: extra.projectId }), ...(extra.title === undefined ? {} : { title: extra.title }) })).id;

            await underRoot("session", row, threadId);

            return row;
        };
        const first = await session(worked, copy.instanceId, { projectId: project.id });
        const second = await session(worked, design.instanceId, { projectId: project.id, title: "그대로" });
        const loose = await session(plain, copy.instanceId);
        const task = (await store.createTask(tenant, { id: id(), projectId: project.id, title: "카피 쓰기", createdBy: { type: "user", userId: project.createdBy }, now: at(1) }))?.id ?? "";

        await underRoot("task", task, worked);
        await sql("insert into os.thread_closure (message_id, tenant_id, at, by_agent_instance_id, result) values ($1, $2, $3, $4, '카피 세 줄을 썼어요')", [worked, tenant, at(5), copy.instanceId]);
        await run();
        await run();

        expect(await store.getSession(tenant, first)).toMatchObject({ taskId: task, title: "가을 카피 세 줄", closure: { at: at(5), by: copy, result: "카피 세 줄을 썼어요" } });
        expect(await store.getSession(tenant, second)).toMatchObject({ taskId: task, title: "그대로", closure: { at: at(5), by: copy, result: "카피 세 줄을 썼어요" } });
        expect(await store.getSession(tenant, loose)).toMatchObject({ projectId: project.id, title: "시안을 봐 줘" });
        expect((await store.getSession(tenant, loose))?.closure).toBeUndefined();
        expect((await store.getSession(tenant, loose))?.taskId).toBeUndefined();
    });

    it("옮기기: 그 작업을 이미 가리키는 같은 에이전트의 세션이 있으면 뿌리 아래 세션은 작업을 받지 않는다 — INV-AGENT-02 를 옮기며 어기지 않게", async () =>
    {
        const store = postgresStore(scratchUrl());

        opened.push(store);

        const tenant = id();

        await store.ensureTenant({ id: tenant, name: "작업이 옮겨 간 조직" }, at(0));

        const project = await projectIn(store, tenant, "겨울 캠페인");
        const copy = await coordinatorIn(store, tenant, "카피");
        const rootId = (await store.addChannelMessage(tenant, { id: id(), channel: { kind: "project", projectId: project.id }, author: { type: "user", userId: project.createdBy }, text: "카피", at: at(1) }))?.id ?? "";
        const task = (await store.createTask(tenant, { id: id(), projectId: project.id, title: "카피 쓰기", createdBy: { type: "user", userId: project.createdBy }, now: at(1) }))?.id ?? "";
        // 양쪽 쓰기가 이미 그 작업에 묶은 세션과, 그 전에 같은 에이전트가 그 작업의 뿌리 아래에서 연 세션
        const tied = (await store.createSession({ id: id(), tenantId: tenant, header: header("일해 줘"), createdAt: at(3), instanceId: copy.instanceId, projectId: project.id, taskId: task })).id;
        const under = (await store.createSession({ id: id(), tenantId: tenant, header: header("일해 줘"), createdAt: at(2), instanceId: copy.instanceId, projectId: project.id })).id;

        await underRoot("session", under, rootId);
        await underRoot("task", task, rootId);
        await run();

        expect((await store.getSession(tenant, under))?.taskId).toBeUndefined();
        expect((await store.listSessions(tenant, { taskIds: [task] })).map((row) => row.id)).toEqual([tied]);
    });
});
