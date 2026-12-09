import { expect, it } from "vitest";

import type { RecordingHeader } from "@os-playground/session";

import { coordinatorIn, makerIn } from "./contract-fixtures";
import type { Store } from "./store";
import type { Actor, AgentActor } from "./roster";

/**
 * DB 계약 가운데 세션이 드는 작업과 끝남(2026-12-09, 뿌리 메시지 층을 걷는 첫걸음). `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ DB 는 끝낸 이가 그 조직의 사람 · 고용한 에이전트인지, 작업이 같은 프로젝트의 것인지, (작업, 에이전트)마다 세션이 하나인지만 지킨다.
 *    누가 언제 끝내고 다시 여는지는 커널이 정한다.
 */
const id = (): string => crypto.randomUUID();

const at = (minute: number): string => `2026-12-09T03:${String(minute).padStart(2, "0")}:00.000Z`;

const header = (prompt: string): RecordingHeader => ({ kind: "header", version: 1, prompt, model: "claude-opus-5-5", recordedAt: at(0), sdkVersion: "0.3.318", mode: "replay" });

interface Scene
{
    readonly person: Actor;
    readonly copy: AgentActor;
    readonly design: AgentActor;
    readonly projectId: string;
    readonly otherProjectId: string;
}

const sceneIn = async (store: Store, tenantId: string): Promise<Scene> =>
{
    const maker = await makerIn(store, tenantId);
    const harmony = await coordinatorIn(store, tenantId, "하모니");
    const copy = await coordinatorIn(store, tenantId, "카피");
    const design = await coordinatorIn(store, tenantId, "디자인");
    const project = await store.createProject(tenantId, { createdBy: maker, id: id(), name: "랜딩 개편", createdAt: at(0), pinned: false, coordinator: harmony });
    const other = await store.createProject(tenantId, { createdBy: maker, id: id(), name: "다른 일", createdAt: at(0), pinned: false, coordinator: harmony });

    return { person: { type: "user", userId: maker }, copy, design, projectId: project?.id ?? "", otherProjectId: other?.id ?? "" };
};

const taskIn = async (store: Store, tenantId: string, scene: Scene, title: string, projectId: string = scene.projectId): Promise<string> =>
    (await store.createTask(tenantId, { id: id(), projectId, title, createdBy: scene.person, now: at(1) }))?.id ?? "";

const sessionIn = async (store: Store, tenantId: string, agent: AgentActor, projectId: string, extra: { readonly taskId?: string } = {}): Promise<string> =>
    (await store.createSession({ id: id(), tenantId, header: header("일해 줘"), createdAt: at(1), projectId, instanceId: agent.instanceId, ...extra })).id;

export const sessionWorkContract = (ready: () => Promise<Store>, a: string, b: string): void =>
{
    it("세션을 끝내면 끝남(때 · 끝낸 이 · 결과)이 세션에 붙고 고친 때는 그대로이며, 다시 끝내면 마지막 기록으로 바뀌고 다시 열면 지워진다", async () =>
    {
        const store = await ready();
        const scene = await sceneIn(store, a);
        const sessionId = await sessionIn(store, a, scene.copy, scene.projectId);
        const byAgent = await store.closeSession(a, sessionId, { at: at(3), by: scene.copy, result: "근거 셋을 정리했어요" });

        expect(byAgent).toMatchObject({ id: sessionId, closure: { at: at(3), by: scene.copy, result: "근거 셋을 정리했어요" }, updatedAt: at(1) });
        expect((await store.getSession(a, sessionId))?.closure).toEqual({ at: at(3), by: scene.copy, result: "근거 셋을 정리했어요" });

        await store.closeSession(a, sessionId, { at: at(4), by: scene.person, result: "" });

        expect((await store.getSession(a, sessionId))?.closure).toEqual({ at: at(4), by: scene.person, result: "" });
        expect(await store.reopenSession(a, sessionId)).toBe(true);
        expect((await store.getSession(a, sessionId))?.closure).toBeUndefined();
        expect(await store.reopenSession(a, sessionId)).toBe(false);
    });

    it("없는 세션 · 조직 밖의 끝낸 이로는 세션을 끝내지 못한다", async () =>
    {
        const store = await ready();
        const scene = await sceneIn(store, a);
        const stranger = await sceneIn(store, b);
        const sessionId = await sessionIn(store, a, scene.copy, scene.projectId);

        expect(await store.closeSession(a, id(), { at: at(2), by: scene.person, result: "" })).toBeUndefined();
        expect(await store.closeSession(a, sessionId, { at: at(2), by: stranger.person, result: "" })).toBeUndefined();
        expect(await store.closeSession(a, sessionId, { at: at(2), by: stranger.copy, result: "" })).toBeUndefined();
        expect((await store.getSession(a, sessionId))?.closure).toBeUndefined();
    });

    it("두 조직: SessionRecordStore.closeSession · SessionRecordStore.reopenSession — 남의 조직의 세션은 끝내지도 다시 열지도 못하고, 끝남은 남의 조직에서 읽히지 않는다", async () =>
    {
        const store = await ready();
        const mine = await sceneIn(store, a);
        const theirs = await sceneIn(store, b);
        const sessionId = await sessionIn(store, a, mine.copy, mine.projectId);

        expect(await store.closeSession(b, sessionId, { at: at(2), by: theirs.person, result: "" })).toBeUndefined();
        expect((await store.getSession(a, sessionId))?.closure).toBeUndefined();

        await store.closeSession(a, sessionId, { at: at(3), by: mine.person, result: "" });

        expect(await store.reopenSession(b, sessionId)).toBe(false);
        expect(await store.getSession(b, sessionId)).toBeUndefined();
        expect((await store.getSession(a, sessionId))?.closure).toMatchObject({ at: at(3) });
    });

    it("INV-AGENT-02 한 작업에 같은 에이전트의 세션은 하나만 서고, 다른 에이전트의 세션은 함께 선다. 세션은 다른 프로젝트의 작업을 가리키지 못한다", async () =>
    {
        const store = await ready();
        const scene = await sceneIn(store, a);
        const taskId = await taskIn(store, a, scene, "카피");
        const elsewhere = await taskIn(store, a, scene, "다른 일의 작업", scene.otherProjectId);
        const first = await sessionIn(store, a, scene.copy, scene.projectId, { taskId });

        await expect(sessionIn(store, a, scene.copy, scene.projectId, { taskId })).rejects.toThrow();
        await expect(sessionIn(store, a, scene.design, scene.projectId, { taskId: elsewhere })).rejects.toThrow();

        const second = await sessionIn(store, a, scene.copy, scene.projectId);
        const designer = await sessionIn(store, a, scene.design, scene.projectId);

        expect(await store.setSessionTask(a, second, taskId)).toBe("taken");
        expect(await store.setSessionTask(a, designer, elsewhere)).toBe("missing");
        expect(await store.setSessionTask(a, designer, id())).toBe("missing");
        expect(await store.setSessionTask(a, designer, taskId)).toBe("set");
        expect(await store.setSessionTask(a, designer, taskId)).toBe("taken");
        expect((await store.listSessions(a, { taskIds: [taskId] })).map((session) => session.id).sort()).toEqual([first, designer].sort());
        expect(await store.listSessions(a, { taskIds: [] })).toEqual([]);
    });

    it("같은 에이전트의 두 세션을 함께 한 작업에 묶어도 하나만 서고 늦은 쪽은 taken 이다", async () =>
    {
        const store = await ready();
        const scene = await sceneIn(store, a);
        const taskId = await taskIn(store, a, scene, "카피");
        const one = await sessionIn(store, a, scene.copy, scene.projectId);
        const two = await sessionIn(store, a, scene.copy, scene.projectId);
        const outcomes = await Promise.all([store.setSessionTask(a, one, taskId), store.setSessionTask(a, two, taskId)]);

        expect([...outcomes].sort()).toEqual(["set", "taken"]);
        expect(await store.listSessions(a, { taskIds: [taskId] })).toHaveLength(1);
    });

    it("작업을 지우면 그 작업을 가리키던 세션은 남고 작업만 빈다", async () =>
    {
        const store = await ready();
        const scene = await sceneIn(store, a);
        const taskId = await taskIn(store, a, scene, "카피");
        const sessionId = await sessionIn(store, a, scene.copy, scene.projectId, { taskId });

        expect(await store.deleteTask(a, taskId)).toBe(true);
        expect(await store.getSession(a, sessionId)).not.toHaveProperty("taskId");
        expect(await store.listSessions(a, { taskIds: [taskId] })).toEqual([]);
    });

    it("두 조직: SessionRecordStore.setSessionTask · SessionRecordStore.listSessions — 남의 조직의 세션을 작업에 묶지 못하고, 작업으로 거른 목록 · 프로젝트로 거른 목록에 남의 조직의 세션이 나오지 않는다", async () =>
    {
        const store = await ready();
        const mine = await sceneIn(store, a);
        const theirs = await sceneIn(store, b);
        const taskId = await taskIn(store, a, mine, "카피");
        const ours = await sessionIn(store, a, mine.copy, mine.projectId, { taskId });
        const foreign = await sessionIn(store, b, theirs.copy, theirs.projectId);

        expect(await store.setSessionTask(b, ours, taskId)).toBe("missing");
        expect(await store.setSessionTask(b, foreign, taskId)).toBe("missing");
        expect(await store.setSessionTask(a, foreign, taskId)).toBe("missing");
        expect((await store.listSessions(a, { taskIds: [taskId] })).map((session) => session.id)).toEqual([ours]);
        expect(await store.listSessions(b, { taskIds: [taskId] })).toEqual([]);
        expect((await store.listSessions(b, { projectId: theirs.projectId })).map((session) => session.id)).toEqual([foreign]);
        expect(await store.listSessions(b, { projectId: mine.projectId })).toEqual([]);
    });
};
