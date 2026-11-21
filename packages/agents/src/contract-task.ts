import { expect, it } from "vitest";

import { coordinatorIn, makerIn } from "./contract-fixtures";
import type { Store } from "./store";
import type { NewTask } from "./store-tasks";
import type { Actor, AgentActor } from "./roster";

/**
 * DB 계약 가운데 프로젝트 보드의 작업(`os.task` · `os.task_need`, 2026-11-20). `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ 누가 무엇을 하는지는 도메인(`task.ts`)이 판정한다. DB 는 조직 · 프로젝트의 참조, 멱등 키, 버전 조건, 준비된 할 일 고르기, 함께 지우기만 지킨다.
 */
const id = (): string => crypto.randomUUID();

const at = (minute: number): string => `2026-11-20T03:${String(minute).padStart(2, "0")}:00.000Z`;

interface Scene
{
    readonly person: Actor;
    readonly harmony: AgentActor;
    readonly copy: AgentActor;
    readonly design: AgentActor;
    readonly projectId: string;
}

const sceneIn = async (store: Store, tenantId: string): Promise<Scene> =>
{
    const maker = await makerIn(store, tenantId);
    const harmony = await coordinatorIn(store, tenantId, "하모니");
    const copy = await coordinatorIn(store, tenantId, "카피");
    const design = await coordinatorIn(store, tenantId, "디자인");
    const project = await store.createProject(tenantId, { createdBy: maker, id: id(), name: "랜딩 개편", createdAt: at(0), pinned: false, coordinator: harmony });

    return { person: { type: "user", userId: maker }, harmony, copy, design, projectId: project?.id ?? "" };
};

/** 그 프로젝트 채널에 남긴 사람의 글 하나. 작업 스레드의 뿌리 메시지로 쓴다 */
const rootMessage = async (store: Store, tenantId: string, scene: Scene, projectId: string = scene.projectId): Promise<string> =>
    (await store.addChannelMessage(tenantId, { id: id(), channel: { kind: "project", projectId }, author: scene.person, text: "브리프", at: at(1) }))?.id ?? "";

const draft = (scene: Scene, title: string, extra: Partial<NewTask> = {}): NewTask => ({ id: id(), projectId: scene.projectId, title, createdBy: scene.person, now: at(1), ...extra });

export const taskContract = (ready: () => Promise<Store>, a: string, b: string): void =>
{
    it("작업을 만들면 할 일로 서고, 같은 멱등 키로 다시 만들면 처음 만든 작업을 돌려준다", async () =>
    {
        const store = await ready();
        const scene = await sceneIn(store, a);
        const root = await store.createTask(a, draft(scene, "랜딩 개편", { brief: "새 랜딩을 연다", idempotencyKey: "goal-1", candidateId: scene.harmony.instanceId, dueAt: at(50), createdBy: scene.harmony }));

        expect(root).toEqual({
            id: root?.id,
            tenantId: a,
            projectId: scene.projectId,
            depth: 1,
            title: "랜딩 개편",
            brief: "새 랜딩을 연다",
            status: "todo",
            candidateId: scene.harmony.instanceId,
            dueAt: at(50),
            needs: [],
            ordinal: 1,
            revision: 1,
            idempotencyKey: "goal-1",
            createdBy: scene.harmony,
            createdAt: at(1),
            updatedAt: at(1),
        });
        expect(await store.createTask(a, draft(scene, "다른 제목", { idempotencyKey: "goal-1", createdBy: scene.harmony }))).toEqual(root);

        const twins = await Promise.all([store.createTask(a, draft(scene, "카피", { idempotencyKey: "copy-1", parentId: root?.id, now: at(2) })), store.createTask(a, draft(scene, "카피", { idempotencyKey: "copy-1", parentId: root?.id, now: at(2) }))]);
        const second = await store.createTask(a, draft(scene, "시안", { parentId: root?.id, needs: [twins[0]?.id ?? ""], now: at(3) }));

        expect(twins[0]?.id).toBe(twins[1]?.id);
        expect(twins[0]).toMatchObject({ depth: 2, parentId: root?.id, ordinal: 1, brief: "" });
        expect(second).toMatchObject({ depth: 2, ordinal: 2, needs: [twins[0]?.id] });
        expect((await store.listTasks(a, { projectId: scene.projectId })).map((each) => each.title)).toEqual(["랜딩 개편", "카피", "시안"]);
        expect(await store.getTask(a, second?.id ?? "")).toEqual(second);
    });

    it("멱등 키는 프로젝트마다다 — 다른 프로젝트의 같은 키는 돌려주지 않고 새 작업을 만들며, 만든 이가 다른 같은 키는 처음 작업을 돌려주지 않는다", async () =>
    {
        const store = await ready();
        const scene = await sceneIn(store, a);
        const other = await store.createProject(a, { createdBy: await makerIn(store, a), id: id(), name: "다른 일", createdAt: at(0), pinned: false, coordinator: scene.harmony });
        const first = await store.createTask(a, draft(scene, "카피", { idempotencyKey: "shared-key" }));
        const elsewhere = await store.createTask(a, draft(scene, "남의 프로젝트의 카피", { idempotencyKey: "shared-key", projectId: other?.id ?? "" }));

        expect(elsewhere).toMatchObject({ projectId: other?.id, title: "남의 프로젝트의 카피" });
        expect(elsewhere?.id).not.toBe(first?.id);
        expect(await store.createTask(a, draft(scene, "다른 이의 다시 쓰기", { idempotencyKey: "shared-key", createdBy: scene.harmony }))).toBeUndefined();
        expect(await store.createTask(a, draft(scene, "같은 이의 다시 쓰기", { idempotencyKey: "shared-key" }))).toEqual(first);
        expect((await store.listTasks(a, { projectId: scene.projectId })).map((each) => each.id)).toEqual([first?.id]);
    });

    it("버전이 맞을 때만 바뀌고, 어긋나면 아무것도 바꾸지 않고 충돌로 답한다", async () =>
    {
        const store = await ready();
        const scene = await sceneIn(store, a);
        const task = await store.createTask(a, draft(scene, "카피"));
        const updated = await store.updateTask(a, task?.id ?? "", 1, { status: "in_progress", assignee: scene.copy, now: at(2) });

        expect(updated).toEqual({ kind: "updated", from: "todo", task: { ...task, status: "in_progress", assignee: scene.copy, revision: 2, updatedAt: at(2) } });

        const current = updated.kind === "updated" ? updated.task : task;
        const stale = await store.updateTask(a, task?.id ?? "", 1, { status: "blocked", block: { kind: "needs_input", reason: "어느 톤으로 쓸까요?" }, now: at(3) });

        expect(stale).toEqual({ kind: "conflict", task: current });
        expect(await store.getTask(a, task?.id ?? "")).toEqual(current);
        expect(await store.updateTask(a, id(), 1, { title: "없는 작업", now: at(3) })).toEqual({ kind: "missing" });
        // ⚠ 막힘에는 이유가 있어야 하는 것처럼 줄의 모양이 DB 의 검사와 맞지 않으면 쓰지 않는다
        expect(await store.updateTask(a, task?.id ?? "", 2, { status: "blocked", now: at(3) })).toEqual({ kind: "invalid" });
        // ⚠ 작업 스레드는 그 프로젝트 채널의 메시지만 가리키고, 때는 ISO 시각이다. 다른 프로젝트 · 없는 메시지 · 꼴이 다른 값은 쓰지 않는다
        const elsewhere = await store.createProject(a, { createdBy: await makerIn(store, a), id: id(), name: "다른 일", createdAt: at(0), pinned: false, coordinator: scene.harmony });

        expect(await store.updateTask(a, task?.id ?? "", 2, { threadId: await rootMessage(store, a, scene, elsewhere?.id ?? ""), now: at(3) })).toEqual({ kind: "invalid" });
        expect(await store.updateTask(a, task?.id ?? "", 2, { threadId: id(), now: at(3) })).toEqual({ kind: "invalid" });
        expect(await store.updateTask(a, task?.id ?? "", 2, { threadId: "스레드", now: at(3) })).toEqual({ kind: "invalid" });
        expect(await store.updateTask(a, task?.id ?? "", 2, { dueAt: "내일", now: at(3) })).toEqual({ kind: "invalid" });
        expect(await store.getTask(a, task?.id ?? "")).toEqual(current);

        const thread = await rootMessage(store, a, scene);
        const linked = await store.updateTask(a, task?.id ?? "", 2, { threadId: thread, dueAt: at(40), now: at(3) });

        expect(linked).toMatchObject({ kind: "updated", task: { threadId: thread, dueAt: at(40), revision: 3 } });

        const blocked = await store.updateTask(a, task?.id ?? "", 3, { status: "blocked", block: { kind: "awaiting_approval", reason: "올려도 될까요?" }, now: at(4) });
        const released = await store.updateTask(a, task?.id ?? "", 4, { status: "todo", assignee: null, block: null, now: at(5) });

        expect(blocked).toMatchObject({ kind: "updated", from: "in_progress", task: { status: "blocked", block: { kind: "awaiting_approval", reason: "올려도 될까요?" }, revision: 4 } });
        expect(released).toMatchObject({ kind: "updated", from: "blocked", task: { status: "todo", revision: 5 } });
        expect(released.kind === "updated" ? [released.task.assignee, released.task.block] : []).toEqual([undefined, undefined]);
    });

    it("함께 담당해도 한 담당자만 남는다", async () =>
    {
        const store = await ready();
        const scene = await sceneIn(store, a);
        const task = await store.createTask(a, draft(scene, "카피"));
        const both = await Promise.all([scene.copy, scene.design].map(async (who) => store.updateTask(a, task?.id ?? "", 1, { status: "in_progress", assignee: who, now: at(2) })));
        const winner = both.find((each) => each.kind === "updated");

        expect(both.map((each) => each.kind).sort()).toEqual(["conflict", "updated"]);
        expect((await store.getTask(a, task?.id ?? ""))?.assignee).toEqual(winner?.kind === "updated" ? winner.task.assignee : undefined);

        const other = await store.createTask(a, draft(scene, "시안"));
        const claims = await Promise.all([store.claimNextTask(a, scene.projectId, scene.copy, at(3)), store.claimNextTask(a, scene.projectId, scene.design, at(3))]);

        expect(claims.filter((each) => each !== undefined).map((each) => each?.id)).toEqual([other?.id]);
    });

    it("준비된 할 일 가운데 가장 오래된 것을 담당한다. 앞선 작업이 남은 것은 건너뛴다", async () =>
    {
        const store = await ready();
        const scene = await sceneIn(store, a);
        const research = await store.createTask(a, draft(scene, "자료 조사", { now: at(2) }));
        const copy = await store.createTask(a, draft(scene, "카피", { now: at(1), needs: [research?.id ?? ""] }));
        const reserved = await store.createTask(a, draft(scene, "시안", { now: at(0), candidateId: scene.design.instanceId }));
        const later = await store.createTask(a, draft(scene, "검토", { now: at(3) }));
        const first = await store.claimNextTask(a, scene.projectId, scene.copy, at(10));

        expect(first).toMatchObject({ id: research?.id, status: "in_progress", assignee: scene.copy, revision: 2, updatedAt: at(10) });
        expect(await store.updateTask(a, research?.id ?? "", 2, { status: "done", result: "자료를 모았어요", now: at(11) })).toMatchObject({ kind: "updated" });
        expect((await store.claimNextTask(a, scene.projectId, scene.copy, at(12)))?.id).toBe(copy?.id);
        expect((await store.claimNextTask(a, scene.projectId, scene.copy, at(13)))?.id).toBe(later?.id);
        expect(await store.claimNextTask(a, scene.projectId, scene.copy, at(14))).toBeUndefined();
        expect((await store.claimNextTask(a, scene.projectId, scene.person, at(15)))?.id).toBe(reserved?.id);

        // ⚠ 취소된 앞선 작업은 완료가 아니다. 앞선 작업을 바꾸면 버전이 올라 옛 버전으로 담당하지 못한다
        const dropped = await store.createTask(a, draft(scene, "번역", { now: at(4) }));
        const waits = await store.createTask(a, draft(scene, "번역 검토", { now: at(5), needs: [dropped?.id ?? ""] }));

        await store.updateTask(a, dropped?.id ?? "", 1, { status: "canceled", now: at(16) });
        expect(await store.claimNextTask(a, scene.projectId, scene.design, at(17))).toBeUndefined();
        expect(await store.setTaskNeeds(a, waits?.id ?? "", [research?.id ?? "", research?.id ?? ""], at(18))).toMatchObject({ kind: "set", ready: true, task: { needs: [research?.id], revision: 2 } });
        expect(await store.setTaskNeeds(a, waits?.id ?? "", [dropped?.id ?? ""], at(18))).toMatchObject({ kind: "set", ready: false, task: { revision: 3 } });

        const elsewhere = await store.createProject(a, { createdBy: await makerIn(store, a), id: id(), name: "다른 일", createdAt: at(0), pinned: false, coordinator: scene.harmony });
        const outside = await store.createTask(a, draft(scene, "다른 일의 작업", { projectId: elsewhere?.id ?? "" }));

        expect(await store.setTaskNeeds(a, waits?.id ?? "", [outside?.id ?? ""], at(19))).toEqual({ kind: "invalid" });
        expect(await store.setTaskNeeds(a, waits?.id ?? "", [waits?.id ?? ""], at(19))).toEqual({ kind: "invalid" });
        expect(await store.createTask(a, draft(scene, "섞인 앞선 작업", { needs: [outside?.id ?? ""] }))).toBeUndefined();
    });

    it("부모를 지우면 자식과 앞선 작업의 줄이 함께 지워진다", async () =>
    {
        const store = await ready();
        const scene = await sceneIn(store, a);
        const root = await store.createTask(a, draft(scene, "랜딩 개편"));
        const child = await store.createTask(a, draft(scene, "카피", { parentId: root?.id }));
        const grandchild = await store.createTask(a, draft(scene, "헤드라인", { parentId: child?.id }));
        const waiting = await store.createTask(a, draft(scene, "발표", { needs: [child?.id ?? ""] }));

        expect(await store.deleteTask(a, root?.id ?? "")).toBe(true);
        expect(await store.getTask(a, child?.id ?? "")).toBeUndefined();
        expect(await store.getTask(a, grandchild?.id ?? "")).toBeUndefined();
        expect((await store.listTasks(a, { projectId: scene.projectId })).map((each) => [each.id, each.needs])).toEqual([[waiting?.id, []]]);
        expect(await store.deleteTask(a, root?.id ?? "")).toBe(false);

        const d1 = await store.createTask(a, draft(scene, "1"));
        const d2 = await store.createTask(a, draft(scene, "2", { parentId: d1?.id }));
        const d3 = await store.createTask(a, draft(scene, "3", { parentId: d2?.id }));
        const d4 = await store.createTask(a, draft(scene, "4", { parentId: d3?.id }));

        expect(d4?.depth).toBe(4);
        expect(await store.createTask(a, draft(scene, "5", { parentId: d4?.id }))).toBeUndefined();
    });

    it("두 조직: TaskStore.createTask · TaskStore.listTasks · TaskStore.getTask · TaskStore.updateTask · TaskStore.claimNextTask · TaskStore.setTaskNeeds · TaskStore.deleteTask — 한 조직의 작업 · 앞선 작업 · 담당은 다른 조직의 목록 · 조회 · 담당하기 어디에도 나오지 않는다", async () =>
    {
        const store = await ready();
        const mine = await sceneIn(store, a);
        const theirs = await sceneIn(store, b);
        const need = await store.createTask(a, draft(mine, "자료 조사", { idempotencyKey: "same-key" }));
        const task = await store.createTask(a, draft(mine, "카피", { needs: [need?.id ?? ""] }));
        const held = await store.claimNextTask(a, mine.projectId, mine.copy, at(2));

        expect(held?.id).toBe(need?.id);
        expect(await store.listTasks(b, { projectId: mine.projectId })).toEqual([]);
        expect(await store.listTasks(b, { assignee: mine.copy })).toEqual([]);
        expect(await store.getTask(b, task?.id ?? "")).toBeUndefined();
        expect(await store.claimNextTask(b, mine.projectId, theirs.copy, at(3))).toBeUndefined();
        expect(await store.claimNextTask(a, mine.projectId, theirs.copy, at(3))).toBeUndefined();
        expect(await store.updateTask(b, need?.id ?? "", 2, { status: "done", result: "남의 것", now: at(3) })).toEqual({ kind: "missing" });
        expect(await store.updateTask(a, task?.id ?? "", 1, { status: "in_progress", assignee: theirs.copy, now: at(3) })).toEqual({ kind: "invalid" });
        expect(await store.updateTask(a, task?.id ?? "", 1, { candidateId: theirs.design.instanceId, now: at(3) })).toEqual({ kind: "invalid" });
        expect(await store.updateTask(a, task?.id ?? "", 1, { threadId: await rootMessage(store, b, theirs), now: at(3) })).toEqual({ kind: "invalid" });
        expect(await store.setTaskNeeds(b, task?.id ?? "", [], at(3))).toEqual({ kind: "missing" });
        expect(await store.deleteTask(b, task?.id ?? "")).toBe(false);
        expect(await store.createTask(b, draft(theirs, "남의 프로젝트에", { projectId: mine.projectId }))).toBeUndefined();
        expect(await store.createTask(b, draft(theirs, "남의 부모 아래", { parentId: task?.id }))).toBeUndefined();
        expect(await store.createTask(b, draft(theirs, "남의 앞선 작업", { needs: [need?.id ?? ""] }))).toBeUndefined();
        expect(await store.createTask(a, draft(mine, "남의 후보", { candidateId: theirs.copy.instanceId }))).toBeUndefined();
        expect(await store.createTask(a, draft(mine, "남이 만든 것", { createdBy: theirs.person }))).toBeUndefined();

        const ours = await store.createTask(b, draft(theirs, "우리 것", { idempotencyKey: "same-key" }));

        expect(ours?.id).not.toBe(need?.id);
        expect(await store.setTaskNeeds(b, ours?.id ?? "", [need?.id ?? ""], at(4))).toEqual({ kind: "invalid" });
        expect((await store.listTasks(b, {})).map((each) => each.id)).toEqual([ours?.id]);
        expect((await store.listTasks(a, { assignee: mine.copy })).map((each) => each.id)).toEqual([need?.id]);
        expect(await store.getTask(a, task?.id ?? "")).toEqual(task);
    });
};
