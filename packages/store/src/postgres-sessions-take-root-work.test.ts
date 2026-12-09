import { readFileSync } from "node:fs";
import { join } from "node:path";

import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";

import { coordinatorIn, projectIn } from "@os-playground/agents/contract";
import type { RecordingHeader } from "@os-playground/session";

import { postgresStore, type PostgresStore } from "./postgres-store";

/**
 * 마이그레이션 `20261209001000_sessions_take_root_work.sql` 의 옮기는 몸(「옮기기 시작」 ~ 「옮기기 끝」)을 다시 실행해 잰다(2026-12-09).
 * 파일 DB 는 같은 규칙을 `packages/agents` 의 `session-legacy.test.ts` 가 잰다.
 *
 * ⚠ 옛 칸을 아직 지우지 않았으므로 지금 스키마의 DB 에 바로 심고 몸을 실행한다. 양쪽 쓰기 전의 줄처럼 세션의 새 칸은 비운 채로 심는다.
 * ⚠ `DATABASE_URL` 이 있을 때만 실행된다. 장면마다 새 조직을 세운다.
 */
const url = process.env["DATABASE_URL"];
const opened: Array<PostgresStore> = [];
const MIGRATION = join(import.meta.dirname, "../../../supabase/migrations/20261209001000_sessions_take_root_work.sql");

afterAll(async () =>
{
    await Promise.all(opened.map((store) => store.close()));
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

const run = async (): Promise<void> =>
{
    const client = new pg.Client({ connectionString: url });

    await client.connect();

    try
    {
        await client.query(body());
    }
    finally
    {
        await client.end();
    }
};

describe.skipIf(url === undefined)("Postgres 의 마이그레이션 20261209001000", () =>
{
    it("옮기기: 끝난 스레드의 세션은 모두 끝남이 되고 끝낸 이 · 때 · 결과를 그대로 가지며, 작업 스레드의 세션은 그 작업을 가리키고, 프로젝트가 비어 있던 스레드 세션은 뿌리의 프로젝트와 맡긴 멘션을 뺀 뿌리 글의 첫 줄을 제목으로 받는다. 두 번 실행해도 결과가 같다", async () =>
    {
        const store = postgresStore(url ?? "");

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
            (await store.createSession({ id: id(), tenantId: tenant, header: header("일해 줘"), createdAt: at(extra.minute ?? 2), threadId, instanceId, ...(extra.projectId === undefined ? {} : { projectId: extra.projectId }), ...(extra.title === undefined ? {} : { title: extra.title }) })).id;
        const first = await session(worked, copy.instanceId, { projectId: project.id });
        const second = await session(worked, design.instanceId, { projectId: project.id, title: "그대로" });
        const loose = await session(plain, copy.instanceId);
        const task = (await store.createTask(tenant, { id: id(), projectId: project.id, title: "카피 쓰기", createdBy: { type: "user", userId: project.createdBy }, now: at(1) }))?.id ?? "";
        const created = await store.getTask(tenant, task);

        await store.updateTask(tenant, task, created?.revision ?? 0, { threadId: worked, now: at(2) });
        await store.closeThread(tenant, { messageId: worked, at: at(5), by: copy, result: "카피 세 줄을 썼어요" });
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
        const store = postgresStore(url ?? "");

        opened.push(store);

        const tenant = id();

        await store.ensureTenant({ id: tenant, name: "작업이 옮겨 간 조직" }, at(0));

        const project = await projectIn(store, tenant, "겨울 캠페인");
        const copy = await coordinatorIn(store, tenant, "카피");
        const rootId = (await store.addChannelMessage(tenant, { id: id(), channel: { kind: "project", projectId: project.id }, author: { type: "user", userId: project.createdBy }, text: "카피", at: at(1) }))?.id ?? "";
        const task = (await store.createTask(tenant, { id: id(), projectId: project.id, title: "카피 쓰기", createdBy: { type: "user", userId: project.createdBy }, now: at(1) }))?.id ?? "";
        const created = await store.getTask(tenant, task);
        // 양쪽 쓰기가 이미 그 작업에 묶은 세션과, 그 전에 같은 에이전트가 그 작업의 뿌리 아래에서 연 세션
        const tied = (await store.createSession({ id: id(), tenantId: tenant, header: header("일해 줘"), createdAt: at(3), instanceId: copy.instanceId, projectId: project.id, taskId: task })).id;
        const under = (await store.createSession({ id: id(), tenantId: tenant, header: header("일해 줘"), createdAt: at(2), threadId: rootId, instanceId: copy.instanceId, projectId: project.id })).id;

        await store.updateTask(tenant, task, created?.revision ?? 0, { threadId: rootId, now: at(2) });
        await run();

        expect((await store.getSession(tenant, under))?.taskId).toBeUndefined();
        expect((await store.listSessions(tenant, { taskIds: [task] })).map((row) => row.id)).toEqual([tied]);
    });
});
