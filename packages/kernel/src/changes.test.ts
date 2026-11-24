import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig, memoryStore, sessionTopic, type TenantEvent } from "@os-playground/agents";
import { projectIn } from "@os-playground/agents/contract";
import type { SessionEvent } from "@os-playground/session";

import { changeBus, loggingStore, memoryChangeBus } from "./changes";
import type { KernelConfig } from "./config";
import { createAgent, hire } from "./instances";
import { emitter, flushSession, loadSession } from "./registry";
import { openInstanceSession } from "./turns";
import { tempRoot, type TempRoot } from "./testing/root";

/**
 * 조직의 이벤트 로그를 남기는 DB(2026-11-19). 화면이 지켜보는 쓰기와 세션의 답 · 상태가 끝나면 그 조직의 로그에 한 줄이 붙고, 버스에 그 번호가 알려진다.
 * 메모리 DB 로 실행한다.
 */
const A = "00000000-0000-4000-8000-0000000000aa";
const B = "00000000-0000-4000-8000-0000000000bb";
const NOW = "2026-11-19T00:00:00.000Z";

const watched = (tenantId: string): { readonly bus: ReturnType<typeof memoryChangeBus>; readonly seen: Array<number> } =>
{
    const bus = memoryChangeBus();
    const seen: Array<number> = [];

    bus.subscribe(tenantId, (seq) => seen.push(seq));

    return { bus, seen };
};

const message = { id: "m1", channel: { kind: "project", projectId: "p1" }, author: { type: "user", userId: "u1" }, text: "안녕", at: NOW } as const;

describe("조직의 로그를 남기는 DB", () =>
{
    it("채널에 글을 쓰면 로그에 한 줄이 붙고 버스에 그 번호가 알려진다", async () =>
    {
        const { bus, seen } = watched(A);
        const store = loggingStore(memoryStore(), bus.publish);

        await store.addChannelMessage(A, message);
        await store.addChannelMessage(A, { ...message, id: "m2" });

        const read = await store.readTenantEvents(A, 0);

        expect(read.events.map((event) => [event.seq, event.kind, event.topics])).toEqual([[1, "message.posted", ["channel:project:p1"]], [2, "message.posted", ["channel:project:p1"]]]);
        expect(seen).toEqual([1, 2]);
    });

    it("던진 쓰기는 로그에 남지 않는다", async () =>
    {
        const { bus, seen } = watched(A);
        const store = loggingStore({ ...memoryStore(), addChannelMessage: async () => { throw new Error("시험의 가짜 DB"); } }, bus.publish);

        await expect(store.addChannelMessage(A, message)).rejects.toThrow("시험의 가짜 DB");

        expect((await store.readTenantEvents(A, 0)).head).toBe(0);
        expect(seen).toEqual([]);
    });

    it("읽기와 지켜보지 않는 쓰기는 남지 않고, 한 조직의 쓰기는 다른 조직의 로그 · 버스에 닿지 않는다", async () =>
    {
        const { bus, seen } = watched(B);
        const store = loggingStore(memoryStore(), bus.publish);

        await store.listChannelMessages(A, { kind: "project", projectId: "p1" });
        await store.ensureTenant({ id: A, name: "가" }, NOW);
        await store.addChannelMessage(A, message);

        expect((await store.readTenantEvents(A, 0)).head).toBe(1);
        expect((await store.readTenantEvents(B, 0)).head).toBe(0);
        expect(seen).toEqual([]);
    });

    it("번호만 받는 쓰기는 쓰기 전에 DB 에서 그 채널을 읽어 토픽에 단다 — 다시 연 스레드도 그 채널의 흐름을 깨운다", async () =>
    {
        const store = loggingStore(memoryStore(), () => undefined);

        await store.ensureTenant({ id: A, name: "가" }, NOW);
        await store.ensureMember(A, { userId: "u1", role: "owner", name: "가" }, NOW);

        const project = await projectIn(store, A, "캠페인");
        const root = await store.addChannelMessage(A, { id: "00000000-0000-4000-8000-0000000000a1", channel: { kind: "project", projectId: project.id }, author: { type: "user", userId: "u1" }, text: "조사해 줘", at: NOW });

        await store.closeThread(A, { messageId: root?.id ?? "", at: NOW, by: { type: "user", userId: "u1" }, result: "" });
        await store.reopenThread(A, root?.id ?? "");

        const events = (await store.readTenantEvents(A, 0)).events;

        expect(root).toBeDefined();
        expect(events.at(-1)).toMatchObject({ kind: "thread.reopened", topics: expect.arrayContaining([`thread:${root?.id ?? ""}`, `channel:project:${project.id}`]) });
    });

    it("작업을 만들고 담당하고 끝내면 그 전이의 종류가 프로젝트 · 작업 · 부모의 토픽으로 로그에 서고, 충돌한 쓰기는 남지 않는다", async () =>
    {
        const store = loggingStore(memoryStore(), () => undefined);

        await store.ensureTenant({ id: A, name: "가" }, NOW);
        await store.ensureMember(A, { userId: "u1", role: "owner", name: "가" }, NOW);

        const definition = await store.createAgent(A, { id: "a1", config: blankConfig("카피"), now: NOW });
        const memory = await store.createMemoryStore(A, { id: "ms1", name: "카피", createdAt: NOW });
        const copy = await store.hire(A, { id: "d1", agentId: definition.id, name: "카피", home: "/homes/카피", memoryStoreId: memory.id, hiredAt: NOW });
        const project = await store.createProject(A, { id: "p1", name: "랜딩 개편", createdAt: NOW, pinned: false, createdBy: "u1", coordinator: { type: "instance", instanceId: copy?.id ?? "" } });
        const before = (await store.readTenantEvents(A, 0)).head;
        const person = { type: "user", userId: "u1" } as const;
        const root = await store.createTask(A, { id: "k1", projectId: project?.id ?? "", title: "랜딩 개편", createdBy: person, now: NOW });
        const leaf = await store.createTask(A, { id: "k2", projectId: project?.id ?? "", parentId: root?.id, title: "카피", createdBy: person, now: NOW });

        await store.claimNextTask(A, "p1", { type: "instance", instanceId: "d1" }, NOW);
        await store.updateTask(A, "k2", 1, { status: "in_progress", assignee: person, now: NOW });
        await store.updateTask(A, "k1", 2, { status: "blocked", block: { kind: "needs_input", reason: "어느 톤으로 쓸까요?" }, now: NOW });

        const events = (await store.readTenantEvents(A, before)).events;

        expect(leaf).toBeDefined();
        expect(events.map((event) => [event.kind, event.topics])).toEqual([
            ["task.created", ["channel:project:p1", "task:k1"]],
            ["task.created", ["channel:project:p1", "task:k2", "task:k1"]],
            ["task.started", ["channel:project:p1", "task:k1"]],
            ["task.started", ["channel:project:p1", "task:k2", "task:k1"]],
            ["task.blocked", ["channel:project:p1", "task:k1"]],
        ]);
        expect((await store.updateTask(A, "k2", 1, { status: "done", result: "옛 버전으로 끝냄", now: NOW })).kind).toBe("conflict");
        expect((await store.readTenantEvents(A, 0)).head).toBe(before + events.length);
    });
});

describe("세션의 이벤트", () =>
{
    let temp: TempRoot;
    let config: KernelConfig;

    beforeAll(() =>
    {
        temp = tempRoot("kernel-changes-");
        config = temp.config;
    });

    afterAll(() => temp.cleanup());

    it("턴 중의 흐르는 조각과 도구의 오감은 로그에 남지 않고 답과 상태만 남는다", async () =>
    {
        const instance = await hire((await createAgent(blankConfig("카피"), config)).id, { name: "카피" }, config);
        const sessionId = (await openInstanceSession(instance?.id ?? "", config))?.id ?? "";
        const session = await loadSession(sessionId, config);
        const head = (await config.store.readTenantEvents(config.tenantId, 0, 1)).head;
        const announced: Array<number> = [];
        const stop = changeBus().subscribe(config.tenantId, (seq) => announced.push(seq));
        const turn: ReadonlyArray<SessionEvent> = [
            { kind: "user.said", text: "가을 카피를 써 줘" },
            { kind: "assistant.delta", text: "가을", messageId: "msg1", index: 0 },
            { kind: "assistant.delta", text: " 카피", messageId: "msg1", index: 0 },
            { kind: "tool.called", toolUseId: "t1", name: "Read", input: { file_path: "a.md" } },
            { kind: "tool.returned", toolUseId: "t1", output: "내용", isError: false },
            { kind: "assistant.text", text: "가을 카피예요.", messageId: "msg1", index: 0 },
            { kind: "session.finished", subtype: "success", isError: false, costUsd: 0, durationMs: 1, turns: 1, usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, result: "가을 카피예요." },
        ];

        for (const event of turn)
        {
            if (session !== undefined)
            {
                emitter(session)(event);
            }
        }

        await flushSession(sessionId);
        stop();

        const logged: ReadonlyArray<TenantEvent> = (await config.store.readTenantEvents(config.tenantId, head, 100)).events;

        expect(logged.map((event) => event.kind)).toEqual(["session.event", "session.event", "session.event"]);
        expect(logged.every((event) => event.topics.includes(sessionTopic(sessionId)) && event.topics.includes(`instance:${instance?.id ?? ""}`))).toBe(true);
        expect(announced).toEqual(logged.map((event) => event.seq));
    });
});
