import { describe, expect, it } from "vitest";

import { activeCount, actorOfTask, applyTask, childrenSettled, readiness, type AssigneeActor, type Task, type TaskActor } from "./task";
import { canCreate, canSetNeeds, needsFit, tidyNeeds } from "./task-plan";
import { transition } from "./task-transition";

/**
 * 프로젝트 보드의 작업 규칙(2026-11-20, `docs/research/프로젝트-보드-계획.md` 「작업」). 상태 · 담당 · 막힘 · 위계 · 한도 · 버전을 잰다.
 *
 * ⚠ 계획의 「누가 무엇을 하나」 표대로 사람은 무엇이든 한다(프로젝트를 다루는 사람이 한 명이다). 그래서 「담당자만」은 에이전트 가운데 담당자만이라는 뜻이다.
 */
const NOW = "2026-11-20T00:00:00.000Z";

const person: TaskActor = { kind: "person", userId: "u-1" };
const harmony: TaskActor = { kind: "harmony", instanceId: "d-harmony" };
const copy: TaskActor = { kind: "agent", instanceId: "d-copy" };
const design: TaskActor = { kind: "agent", instanceId: "d-design" };
const system: TaskActor = { kind: "system" };

const task = (id: string, extra: Partial<Task> = {}): Task => ({
    id,
    tenantId: "t-1",
    projectId: "p-1",
    depth: 1,
    title: id,
    brief: "",
    status: "todo",
    needs: [],
    ordinal: 1,
    revision: 1,
    createdBy: { type: "user", userId: "u-1" },
    createdAt: NOW,
    updatedAt: NOW,
    ...extra,
});

/** 그 행위자가 담당해 진행 중인 작업 */
const held = (id: string, by: AssigneeActor, extra: Partial<Task> = {}): Task => task(id, { status: "in_progress", assignee: actorOfTask(by), ...extra });

/** 뿌리(하모니가 담당) 아래에 자식 둘을 둔 트리 */
const tree = (): ReadonlyArray<Task> => [
    held("root", harmony),
    held("leaf", copy, { parentId: "root", depth: 2 }),
    task("sibling", { parentId: "root", depth: 2 }),
];

const refusal = (verdict: { readonly kind: string; readonly reason?: string }): string | undefined => (verdict.kind === "refused" ? verdict.reason : undefined);

describe("작업의 준비와 담당", () =>
{
    it("할 일은 앞선 작업이 모두 완료되어야 담당할 수 있다. 하나라도 남았으면 기다림이다", () =>
    {
        const tasks = [task("a", { status: "done" }), task("b", { status: "in_progress", assignee: actorOfTask(design) }), task("c", { needs: ["a", "b"] })];
        const waiting = tasks[2] ?? task("c");

        expect(readiness(waiting, tasks)).toEqual({ kind: "waiting", on: ["b"] });
        expect(refusal(transition(waiting, { kind: "claim" }, copy, { tasks, active: 0 }))).toBe("waiting");

        const doneAll = [task("a", { status: "done" }), task("b", { status: "done" }), waiting];

        expect(readiness(waiting, doneAll)).toEqual({ kind: "ready" });
        expect(transition(waiting, { kind: "claim" }, copy, { tasks: doneAll, active: 0 }).kind).toBe("ok");
        expect(readiness(task("d"), [])).toEqual({ kind: "ready" });
        expect(readiness(held("e", copy), [])).toEqual({ kind: "not_todo" });
    });

    it("취소된 앞선 작업은 완료로 치지 않는다 — 기다리는 작업을 부모의 담당자가 정한다", () =>
    {
        const tasks = [...tree(), task("canceled", { parentId: "root", depth: 2, status: "canceled" }), task("waits", { parentId: "root", depth: 2, needs: ["canceled"] })];
        const waits = tasks[4] ?? task("waits");

        expect(readiness(waits, tasks)).toEqual({ kind: "waiting", on: ["canceled"] });
        expect(canSetNeeds(waits, [], harmony, tasks)).toEqual({ kind: "ok" });
        expect(canSetNeeds(waits, [], person, tasks)).toEqual({ kind: "ok" });
        expect(refusal(canSetNeeds(waits, [], copy, tasks))).toBe("forbidden");
    });

    it("담당하면 진행 중이 되고 담당자가 선다. 이미 진행 중인 작업은 다른 이가 담당하지 못한다", () =>
    {
        const todo = task("a");

        expect(transition(todo, { kind: "claim" }, copy, { tasks: [todo], active: 0 })).toEqual({ kind: "ok", patch: { status: "in_progress", assignee: { type: "instance", instanceId: "d-copy" } } });
        expect(transition(todo, { kind: "claim" }, person, { tasks: [todo] })).toEqual({ kind: "ok", patch: { status: "in_progress", assignee: { type: "user", userId: "u-1" } } });

        const taken = held("b", copy);

        expect(refusal(transition(taken, { kind: "claim" }, design, { tasks: [taken], active: 0 }))).toBe("wrong_status");
        expect(refusal(transition(taken, { kind: "claim" }, person, { tasks: [taken] }))).toBe("wrong_status");
    });

    it("담당 후보가 정해진 작업은 그 에이전트와 사람만 담당한다", () =>
    {
        const reserved = task("a", { candidateId: "d-copy" });
        const scene = { tasks: [reserved], active: 0 };

        expect(transition(reserved, { kind: "claim" }, copy, scene).kind).toBe("ok");
        expect(transition(reserved, { kind: "claim" }, person, scene).kind).toBe("ok");
        expect(refusal(transition(reserved, { kind: "claim" }, design, scene))).toBe("candidate");
        expect(refusal(transition(reserved, { kind: "claim" }, harmony, scene))).toBe("candidate");
        expect(transition(task("open"), { kind: "claim" }, design, { tasks: [task("open")], active: 0 }).kind).toBe("ok");
    });

    it("에이전트 하나가 동시에 진행하는 작업은 3개까지이고, 막힌 작업은 세지 않는다", () =>
    {
        const blocked = (id: string): Task => held(id, copy, { status: "blocked", block: { kind: "needs_input", reason: "어느 톤으로 쓸까요?" } });
        const busy = [held("a", copy), held("b", copy), held("c", copy), blocked("d"), held("x", design)];
        const eased = [held("a", copy), held("b", copy), blocked("c"), blocked("d")];
        const next = task("next");

        expect(activeCount(busy, "d-copy")).toBe(3);
        expect(refusal(transition(next, { kind: "claim" }, copy, { tasks: [next], active: activeCount(busy, "d-copy") }))).toBe("busy");
        expect(activeCount(eased, "d-copy")).toBe(2);
        expect(transition(next, { kind: "claim" }, copy, { tasks: [next], active: activeCount(eased, "d-copy") }).kind).toBe("ok");
        expect(transition(next, { kind: "claim" }, person, { tasks: [next], active: 9 }).kind).toBe("ok");
    });

    it("담당 해제는 담당자와 사람만 하고, 작업은 할 일로 돌아간다", () =>
    {
        const taken = held("a", copy);
        const back = { kind: "ok", patch: { status: "todo", assignee: null, block: null } };

        expect(transition(taken, { kind: "release" }, copy, { tasks: [taken] })).toEqual(back);
        expect(transition(taken, { kind: "release" }, person, { tasks: [taken] })).toEqual(back);
        expect(refusal(transition(taken, { kind: "release" }, design, { tasks: [taken] }))).toBe("forbidden");
        expect(refusal(transition(taken, { kind: "release" }, harmony, { tasks: [taken] }))).toBe("forbidden");
        expect(refusal(transition(task("b"), { kind: "release" }, person, { tasks: [] }))).toBe("wrong_status");
    });

    it("커널(시스템)은 담당 해제와 막기만 하고 그 밖의 전이는 하지 못한다 — 담당한 세션이 멈추면 할 일로 돌리거나 사람을 기다리게 할 뿐 일을 대신 끝내지 않는다", () =>
    {
        const taken = held("a", copy);
        const blocked = held("b", copy, { status: "blocked", block: { kind: "needs_input", reason: "톤?" } });
        const finished = held("c", copy, { status: "done", result: "끝" });
        const scene = { tasks: [taken, blocked, finished] };

        expect(transition(taken, { kind: "release" }, system, scene)).toEqual({ kind: "ok", patch: { status: "todo", assignee: null, block: null } });
        expect(transition(blocked, { kind: "release" }, system, scene).kind).toBe("ok");
        expect(refusal(transition(task("d"), { kind: "claim" }, system, { tasks: [], active: 0 }))).toBe("forbidden");
        expect(refusal(transition(taken, { kind: "complete", result: "끝" }, system, scene))).toBe("forbidden");
        expect(refusal(transition(taken, { kind: "fail" }, system, scene))).toBe("forbidden");
        expect(transition(taken, { kind: "block", block: { kind: "awaiting_approval", reason: "담당하던 세션을 사람이 멈췄어요." } }, system, scene)).toEqual({ kind: "ok", patch: { status: "blocked", block: { kind: "awaiting_approval", reason: "담당하던 세션을 사람이 멈췄어요." } } });
        expect(refusal(transition(blocked, { kind: "unblock" }, system, scene))).toBe("forbidden");
        expect(refusal(transition(taken, { kind: "cancel" }, system, scene))).toBe("forbidden");
        expect(refusal(transition(finished, { kind: "reopen" }, system, scene))).toBe("forbidden");
        expect(refusal(canCreate({}, system, []))).toBe("forbidden");
        expect(refusal(canSetNeeds(task("d"), [], system, scene.tasks))).toBe("forbidden");
    });
});

describe("막힘", () =>
{
    it("막기는 담당자만 하고 이유와 종류가 있어야 한다", () =>
    {
        const taken = held("a", copy);
        const scene = { tasks: [taken] };

        expect(transition(taken, { kind: "block", block: { kind: "needs_input", reason: "  어느 톤으로 쓸까요?  " } }, copy, scene))
            .toEqual({ kind: "ok", patch: { status: "blocked", block: { kind: "needs_input", reason: "어느 톤으로 쓸까요?" } } });
        expect(transition(taken, { kind: "block", block: { kind: "awaiting_approval", reason: "결제 계정이 필요해요" } }, person, scene).kind).toBe("ok");
        expect(refusal(transition(taken, { kind: "block", block: { kind: "needs_input", reason: "대신 막기" } }, design, scene))).toBe("forbidden");
        expect(refusal(transition(taken, { kind: "block", block: { kind: "needs_input", reason: "   " } }, copy, scene))).toBe("reason_missing");
        expect(refusal(transition(task("b"), { kind: "block", block: { kind: "needs_input", reason: "아직 담당 전" } }, person, { tasks: [] }))).toBe("wrong_status");
    });

    it("needs_input 으로 막힌 작업은 부모의 담당자나 사람이 풀고, 풀리면 같은 담당자가 이어서 진행한다 — 작업 세션의 맥락을 잃지 않게", () =>
    {
        const asking = { block: { kind: "needs_input", reason: "어느 톤으로 쓸까요?" } } as const;
        const tasks = [held("root", harmony), held("leaf", copy, { parentId: "root", depth: 2, status: "blocked", ...asking })];
        const leaf = tasks[1] ?? task("leaf");
        const resumed = { kind: "ok", patch: { status: "in_progress", block: null } };

        expect(transition(leaf, { kind: "unblock" }, harmony, { tasks })).toEqual(resumed);
        expect(transition(leaf, { kind: "unblock" }, person, { tasks })).toEqual(resumed);
        expect(refusal(transition(leaf, { kind: "unblock" }, copy, { tasks }))).toBe("forbidden");
        expect(refusal(transition(leaf, { kind: "unblock" }, design, { tasks }))).toBe("forbidden");

        const root = held("root", design, { status: "blocked", ...asking });

        expect(transition(root, { kind: "unblock" }, harmony, { tasks: [root] })).toEqual(resumed);
        expect(refusal(transition(root, { kind: "unblock" }, design, { tasks: [root] }))).toBe("forbidden");
    });

    it("awaiting_approval 로 막힌 작업은 사람만 푼다 — 에이전트의 글은 승인이 아니다", () =>
    {
        const tasks = [held("root", harmony), held("leaf", copy, { parentId: "root", depth: 2, status: "blocked", block: { kind: "awaiting_approval", reason: "배포해도 될까요?" } })];
        const leaf = tasks[1] ?? task("leaf");

        expect(transition(leaf, { kind: "unblock" }, person, { tasks })).toEqual({ kind: "ok", patch: { status: "in_progress", block: null } });
        expect(refusal(transition(leaf, { kind: "unblock" }, harmony, { tasks }))).toBe("forbidden");
        expect(refusal(transition(leaf, { kind: "unblock" }, copy, { tasks }))).toBe("forbidden");
    });
});

describe("끝내기와 다시 열기", () =>
{
    it("완료와 실패는 담당자만 하고, 완료에는 결과 한 줄이 있다", () =>
    {
        const taken = held("a", copy);
        const scene = { tasks: [taken] };

        expect(transition(taken, { kind: "complete", result: " 카피 세 안을 드라이브에 올렸어요 " }, copy, scene))
            .toEqual({ kind: "ok", patch: { status: "done", result: "카피 세 안을 드라이브에 올렸어요" } });
        expect(transition(taken, { kind: "fail", result: "자료가 없어요" }, copy, scene)).toEqual({ kind: "ok", patch: { status: "failed", result: "자료가 없어요" } });
        expect(transition(taken, { kind: "fail" }, person, scene)).toEqual({ kind: "ok", patch: { status: "failed" } });
        expect(refusal(transition(taken, { kind: "complete", result: "대신 끝냄" }, design, scene))).toBe("forbidden");
        expect(refusal(transition(taken, { kind: "fail" }, harmony, scene))).toBe("forbidden");
        expect(refusal(transition(taken, { kind: "complete", result: "  " }, copy, scene))).toBe("result_missing");
        expect(refusal(transition(taken, { kind: "complete", result: "첫 줄\n둘째 줄" }, copy, scene))).toBe("result_multiline");
        expect(refusal(transition(taken, { kind: "complete", result: "가".repeat(2001) }, copy, scene))).toBe("too_long");
        // ⚠ 거절 이유와 같은 글도 결과 한 줄이다. 결과와 거절을 같은 글로 돌려주면 이 글이 거절로 읽힌다
        expect(transition(taken, { kind: "complete", result: "too_long" }, copy, scene)).toEqual({ kind: "ok", patch: { status: "done", result: "too_long" } });
        expect(transition(taken, { kind: "fail", result: "result_missing" }, copy, scene)).toEqual({ kind: "ok", patch: { status: "failed", result: "result_missing" } });
    });

    it("자식이 하나라도 끝나지 않은 작업은 완료하지 못한다 — 완료는 담당자의 검토다", () =>
    {
        const open = tree();
        const root = open[0] ?? task("root");

        expect(refusal(transition(root, { kind: "complete", result: "랜딩 개편을 마쳤어요" }, harmony, { tasks: open }))).toBe("open_children");

        const settled = [root, task("leaf", { parentId: "root", depth: 2, status: "done" }), task("sibling", { parentId: "root", depth: 2, status: "canceled" })];

        expect(transition(root, { kind: "complete", result: "랜딩 개편을 마쳤어요" }, harmony, { tasks: settled }).kind).toBe("ok");
    });

    it("자식이 모두 끝나도 부모는 저절로 완료되지 않는다", () =>
    {
        const root = held("root", harmony);
        const tasks = [root, task("leaf", { parentId: "root", depth: 2, status: "done" }), task("sibling", { parentId: "root", depth: 2, status: "failed" })];

        expect(childrenSettled(root, tasks)).toBe(true);
        expect(childrenSettled(root, tree())).toBe(false);
        expect(root.status).toBe("in_progress");
        expect(refusal(transition(root, { kind: "complete", result: "끝났어요" }, copy, { tasks }))).toBe("forbidden");
    });

    it("끝난 작업은 다시 열어야 할 일로 돌아오고, 다시 열기는 부모의 담당자와 사람만 한다", () =>
    {
        const tasks = [held("root", harmony), held("leaf", copy, { parentId: "root", depth: 2, status: "done", result: "카피를 썼어요" })];
        const leaf = tasks[1] ?? task("leaf");
        const reopened = { kind: "ok", patch: { status: "todo", assignee: null, block: null, result: null } };

        expect(refusal(transition(leaf, { kind: "claim" }, copy, { tasks, active: 0 }))).toBe("wrong_status");
        expect(transition(leaf, { kind: "reopen" }, harmony, { tasks })).toEqual(reopened);
        expect(transition(leaf, { kind: "reopen" }, person, { tasks })).toEqual(reopened);
        expect(refusal(transition(leaf, { kind: "reopen" }, copy, { tasks }))).toBe("forbidden");
        expect(refusal(transition(held("open", copy, { parentId: "root", depth: 2 }), { kind: "reopen" }, person, { tasks }))).toBe("wrong_status");
        expect(transition(leaf, { kind: "cancel" }, harmony, { tasks }).kind).toBe("refused");
        expect(transition(task("x", { parentId: "root", depth: 2 }), { kind: "cancel" }, harmony, { tasks })).toEqual({ kind: "ok", patch: { status: "canceled", block: null } });
        expect(refusal(transition(task("x", { parentId: "root", depth: 2 }), { kind: "cancel" }, copy, { tasks }))).toBe("forbidden");

        // ⚠ 뿌리 작업은 부모가 없어 하모니가 부모의 담당자 자리를 맡는다(사람이 정했다, 2026-11-20). 뿌리의 담당자인 다른 에이전트는 다시 열지 못한다
        const goal = held("goal", design, { status: "failed" });
        const open = task("open-goal");

        expect(transition(goal, { kind: "reopen" }, harmony, { tasks: [goal] })).toEqual(reopened);
        expect(transition(goal, { kind: "reopen" }, person, { tasks: [goal] })).toEqual(reopened);
        expect(refusal(transition(goal, { kind: "reopen" }, design, { tasks: [goal] }))).toBe("forbidden");
        expect(transition(open, { kind: "cancel" }, harmony, { tasks: [open] })).toEqual({ kind: "ok", patch: { status: "canceled", block: null } });
        expect(refusal(transition(open, { kind: "cancel" }, copy, { tasks: [open] }))).toBe("forbidden");
    });
});

describe("위계와 한도", () =>
{
    it("자식 작업은 부모의 담당자와 사람만 만들고, 뿌리 작업은 하모니와 사람만 만든다", () =>
    {
        const tasks = tree();

        expect(canCreate({}, harmony, tasks)).toEqual({ kind: "ok", depth: 1 });
        expect(canCreate({}, person, tasks)).toEqual({ kind: "ok", depth: 1 });
        expect(refusal(canCreate({}, copy, tasks))).toBe("forbidden");
        expect(canCreate({ parentId: "leaf" }, copy, tasks)).toEqual({ kind: "ok", depth: 3 });
        expect(canCreate({ parentId: "leaf" }, person, tasks)).toEqual({ kind: "ok", depth: 3 });
        expect(refusal(canCreate({ parentId: "leaf" }, harmony, tasks))).toBe("forbidden");
        expect(refusal(canCreate({ parentId: "leaf" }, design, tasks))).toBe("forbidden");
        expect(refusal(canCreate({ parentId: "sibling" }, copy, tasks))).toBe("forbidden");
        expect(refusal(canCreate({ parentId: "elsewhere" }, person, tasks))).toBe("parent_missing");
    });

    it("트리는 4단계까지이고 다섯째 단계는 만들지 못한다", () =>
    {
        const tasks = [
            held("d1", harmony),
            held("d2", copy, { parentId: "d1", depth: 2 }),
            held("d3", copy, { parentId: "d2", depth: 3 }),
            held("d4", copy, { parentId: "d3", depth: 4 }),
        ];

        expect(canCreate({ parentId: "d3" }, copy, tasks)).toEqual({ kind: "ok", depth: 4 });
        expect(refusal(canCreate({ parentId: "d4" }, copy, tasks))).toBe("too_deep");
        expect(refusal(canCreate({ parentId: "d4" }, person, tasks))).toBe("too_deep");
    });

    it("작업 하나의 자식은 15개까지, 프로젝트 하나의 작업은 300개까지다", () =>
    {
        const children = (count: number): ReadonlyArray<Task> => Array.from({ length: count }, (_, index) => task(`c${index}`, { parentId: "root", depth: 2 }));
        const roots = (count: number): ReadonlyArray<Task> => Array.from({ length: count }, (_, index) => task(`r${index}`));

        expect(canCreate({ parentId: "root" }, harmony, [held("root", harmony), ...children(14)]).kind).toBe("ok");
        expect(refusal(canCreate({ parentId: "root" }, harmony, [held("root", harmony), ...children(15)]))).toBe("too_many_children");
        expect(canCreate({}, person, roots(299)).kind).toBe("ok");
        expect(refusal(canCreate({}, person, roots(300)))).toBe("too_many_tasks");
    });

    it("앞선 작업은 같은 프로젝트의 작업만 가리키고, 서로를 기다리는 고리는 만들지 못한다", () =>
    {
        const tasks = [...tree(), task("other", { parentId: "root", depth: 2, needs: ["sibling"] })];
        const sibling = tasks[2] ?? task("sibling");
        const leaf = tasks[1] ?? task("leaf");

        expect(canCreate({ parentId: "root", needs: ["sibling"] }, harmony, tasks).kind).toBe("ok");
        expect(refusal(canCreate({ parentId: "root", needs: ["far"] }, harmony, tasks))).toBe("foreign_need");
        expect(refusal(canCreate({ parentId: "leaf", needs: ["root"] }, copy, tasks))).toBe("cycle");
        expect(canSetNeeds(sibling, ["leaf"], harmony, tasks)).toEqual({ kind: "ok" });
        expect(refusal(canSetNeeds(sibling, ["far"], harmony, tasks))).toBe("foreign_need");
        expect(refusal(canSetNeeds(sibling, ["other"], harmony, tasks))).toBe("cycle");
        expect(refusal(canSetNeeds(sibling, ["sibling"], harmony, tasks))).toBe("cycle");
        // ⚠ 부모는 자식이 끝나야 완료하므로, 자식이 부모를 기다리면 둘 다 멈춘다
        expect(refusal(canSetNeeds(leaf, ["root"], harmony, tasks))).toBe("cycle");
        // DB 의 두 구현이 쓰는 판정: 그 조직에서 찾은 줄 가운데 같은 프로젝트의 다른 작업만 앞선 작업이 된다
        expect(needsFit(sibling, ["leaf"], tasks)).toBe(true);
        expect(needsFit(sibling, ["far"], tasks)).toBe(false);
        expect(needsFit(sibling, ["sibling"], tasks)).toBe(false);
        expect(needsFit(sibling, ["x"], [task("x", { projectId: "p-2" })])).toBe(false);
        expect(tidyNeeds(["b", "a", "b"])).toEqual(["a", "b"]);
    });

    it("상태 바꾸기는 읽은 버전이 지금과 같을 때만 된다 — 둘이 동시에 담당해도 한쪽만 이긴다", () =>
    {
        const read = task("a");
        const first = transition(read, { kind: "claim" }, copy, { tasks: [read], active: 0 });
        const second = transition(read, { kind: "claim" }, design, { tasks: [read], active: 0 });

        expect(first.kind === "ok" && second.kind === "ok").toBe(true);

        const won = applyTask(read, read.revision, { ...(first.kind === "ok" ? first.patch : {}), now: "2026-11-20T00:01:00.000Z" });

        expect(won).toMatchObject({ kind: "updated", from: "todo", task: { status: "in_progress", assignee: { type: "instance", instanceId: "d-copy" }, revision: 2, updatedAt: "2026-11-20T00:01:00.000Z" } });

        const current = won.kind === "updated" ? won.task : read;
        const lost = applyTask(current, read.revision, { ...(second.kind === "ok" ? second.patch : {}), now: "2026-11-20T00:01:00.000Z" });

        expect(lost).toEqual({ kind: "conflict", task: current });
    });
});
