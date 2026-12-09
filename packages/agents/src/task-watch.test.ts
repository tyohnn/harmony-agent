import { describe, expect, it } from "vitest";

import type { Actor } from "./roster";
import { actorOfTask, type AssigneeActor, type Task } from "./task";
import { readyRuns, settledReport, stopVerdict, type WatchPool } from "./task-watch";

/**
 * 작업 감시자의 판정(2026-11-23, `docs/research/프로젝트-보드-계획.md` 「단계」 3). 준비된 할 일을 누구에게 맡기는지, 정리된 자식을 누구에게 보고하는지,
 * 멈춘 세션의 작업을 할 일로 돌리는지를 잰다. 로그를 따라가고 세션을 실행하는 일은 커널의 `task-watch.ts` 다.
 */
const NOW = "2026-11-23T00:00:00.000Z";

const task = (id: string, extra: Partial<Task> = {}): Task => ({
    id,
    tenantId: "t-1",
    projectId: "p-1",
    depth: 2,
    parentId: "root",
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

const agent = (instanceId: string): AssigneeActor => ({ kind: "agent", instanceId });
const held = (id: string, by: string, extra: Partial<Task> = {}): Task => task(id, { status: "in_progress", assignee: actorOfTask(agent(by)), ...extra });

/** 하모니가 담당한 뿌리 */
const rootOnly = (): Task =>
{
    const { parentId: _parent, ...rest } = held("root", "d-harmony", { depth: 1 });

    return rest;
};

const pool = (extra: Partial<WatchPool> = {}): WatchPool => ({
    coordinator: "d-harmony",
    agents: ["d-copy", "d-design"],
    active: new Map(),
    tried: new Map(),
    ...extra,
});

describe("준비된 할 일을 맡기기", () =>
{
    it("담당 후보가 있는 준비된 할 일은 그 후보를 실행하고, 없으면 쉬고 있는 에이전트 하나를 명부 차례로 실행한다 — 할 일이 사람의 말 없이도 굴러가게", () =>
    {
        const tasks = [rootOnly(), task("copy", { candidateId: "d-design" }), task("free")];

        expect(readyRuns(tasks, pool())).toEqual([{ taskId: "copy", instanceId: "d-design" }, { taskId: "free", instanceId: "d-copy" }]);
    });

    it("기다리는 할 일 · 진행 중이거나 끝난 작업 · 부모가 끝난 할 일은 맡기지 않는다 — 지금 담당할 수 있는 일만 끌어간다", () =>
    {
        const closed = { ...rootOnly(), status: "done" as const };
        const waiting = [rootOnly(), task("before"), task("after", { needs: ["before"], candidateId: "d-design" }), held("busy", "d-copy"), task("over", { status: "canceled" })];

        expect(readyRuns(waiting, pool()).map((run) => run.taskId)).toEqual(["before"]);
        expect(readyRuns([closed, task("orphan")], pool())).toEqual([]);
    });

    it("담당 후보가 없는 뿌리 작업과 하모니는 감시자가 고르지 않는다 — 하모니는 뿌리를 채널 세션에서 이끈다", () =>
    {
        const goal = task("goal", { depth: 1 });
        const { parentId: _parent, ...free } = goal;
        const forHarmony = task("ask", { candidateId: "d-harmony" });

        expect(readyRuns([free, forHarmony], pool({ agents: ["d-harmony", "d-copy"] }))).toEqual([]);
        expect(readyRuns([{ ...free, candidateId: "d-copy" }], pool())).toEqual([{ taskId: "goal", instanceId: "d-copy" }]);
    });

    it("담당 후보는 동시 진행이 3개 아래일 때만, 후보가 없는 할 일은 진행 중인 작업이 없는 에이전트에게만 맡긴다 — 한 에이전트에 일이 몰리지 않게", () =>
    {
        const tasks = [rootOnly(), task("a", { candidateId: "d-copy" }), task("b"), task("c")];

        expect(readyRuns(tasks, pool({ active: new Map([["d-copy", 3]]) }))).toEqual([{ taskId: "b", instanceId: "d-design" }]);
        expect(readyRuns(tasks, pool({ active: new Map([["d-copy", 2]]) }))).toEqual([{ taskId: "a", instanceId: "d-copy" }, { taskId: "b", instanceId: "d-design" }]);
        // 한 번에 고를 때도 쉬고 있는 에이전트 하나에 할 일 하나다
        expect(readyRuns([rootOnly(), task("b"), task("c"), task("d")], pool())).toEqual([{ taskId: "b", instanceId: "d-copy" }, { taskId: "c", instanceId: "d-design" }]);
    });

    it("그 작업에 이미 세션이 있는 에이전트는 다시 고르지 않는다 — 감시자가 담당시킨 에이전트가 담당을 놓고 끝나도 같은 할 일로 그 에이전트를 끝없이 다시 실행하지 않게", () =>
    {
        const released = task("copy");

        expect(readyRuns([rootOnly(), released], pool({ tried: new Map([["copy", new Set(["d-copy"])]]) }))).toEqual([{ taskId: "copy", instanceId: "d-design" }]);
        expect(readyRuns([rootOnly(), released], pool({ tried: new Map([["copy", new Set(["d-copy", "d-design"])]]) }))).toEqual([]);
        expect(readyRuns([rootOnly(), { ...released, candidateId: "d-copy" }], pool({ tried: new Map([["copy", new Set(["d-copy"])]]) }))).toEqual([]);
    });
});

describe("정리된 자식의 보고", () =>
{
    const lead: Actor = { type: "instance", instanceId: "d-lead" };
    const branch = held("branch", "d-lead");
    // 부모를 담당한 에이전트의 그 작업 세션과, 세션에서 끝낸 자식의 세션
    const sessions = [{ sessionId: "s-branch", taskId: "branch", instanceId: "d-lead" }, { sessionId: "s-1", taskId: "threaded", instanceId: "d-copy" }, { sessionId: "s-2", taskId: "canceled", instanceId: "d-copy" }];

    it("자식이 완료 · 실패 · 취소되면 부모의 담당자에게 보고가 가고, 작업의 세션이 닫히며 끝난 자식은 스레드 끝 알림이 싣는다 — 한 번의 정리에 보고는 하나다", () =>
    {
        const tasks = [rootOnly(), branch];
        const target = { kind: "lead", instanceId: "d-lead", sessionId: "s-branch" };

        expect(settledReport(task("done", { parentId: "branch", status: "done", result: "끝" }), tasks, "d-harmony", undefined, sessions)).toEqual({ kind: "report", target });
        expect(settledReport(task("failed", { parentId: "branch", status: "failed" }), tasks, "d-harmony", undefined, sessions)).toEqual({ kind: "report", target });
        expect(settledReport(task("canceled", { parentId: "branch", status: "canceled" }), tasks, "d-harmony", { type: "user", userId: "u-1" }, sessions)).toEqual({ kind: "report", target });
        expect(settledReport(task("threaded", { parentId: "branch", status: "done" }), tasks, "d-harmony", undefined, sessions)).toEqual({ kind: "thread" });
        // 하모니가 담당한 부모의 자식은 하모니의 채널 세션에 간다
        expect(settledReport(task("leaf", { status: "done" }), tasks, "d-harmony", undefined, sessions)).toEqual({ kind: "report", target: { kind: "coordinator" } });
        expect(settledReport(task("open", { parentId: "branch", status: "in_progress" }), tasks, "d-harmony", undefined, sessions)).toEqual({ kind: "none" });
    });

    it("스스로 정리한 자식은 자신에게 보고하지 않고, 뿌리 작업과 사람이 담당한 부모는 보고하지 않는다 — 제 일로 제 세션을 실행하지 않게", () =>
    {
        const tasks = [rootOnly(), branch, held("human", "x", { assignee: { type: "user", userId: "u-1" } })];

        expect(settledReport(task("c", { parentId: "branch", status: "canceled" }), tasks, "d-harmony", lead, sessions)).toEqual({ kind: "none" });
        expect(settledReport(task("c", { status: "canceled" }), tasks, "d-harmony", { type: "instance", instanceId: "d-harmony" }, sessions)).toEqual({ kind: "none" });
        expect(settledReport({ ...rootOnly(), status: "done" }, tasks, "d-harmony", undefined, sessions)).toEqual({ kind: "none" });
        expect(settledReport(task("c", { parentId: "human", status: "done" }), tasks, "d-harmony", undefined, sessions)).toEqual({ kind: "none" });
    });

    it("하모니가 없는 프로젝트에서 하모니에게 갈 보고는 아무도 실행하지 않는다 — 빈 번호를 받는 이로 삼지 않게", () =>
    {
        const tasks = [rootOnly(), branch];

        expect(settledReport(task("leaf", { status: "done" }), tasks, undefined, undefined, sessions)).toEqual({ kind: "none" });
        expect(settledReport(task("leaf", { status: "canceled" }), tasks, undefined, { type: "instance", instanceId: "" }, sessions)).toEqual({ kind: "none" });
        expect(settledReport(task("done", { parentId: "branch", status: "done" }), tasks, undefined, undefined, sessions)).toEqual({ kind: "report", target: { kind: "lead", instanceId: "d-lead", sessionId: "s-branch" } });
    });
});

describe("멈춘 세션의 작업", () =>
{
    const failed = { stop: "failed", report: false } as const;

    it("담당한 세션이 오류로 실패하면 진행 중인 그 작업만 할 일로 돌리고, 막힌 작업과 남이 담당한 작업은 그대로 둔다 — 막힘은 풀리면 같은 담당자가 잇는다", () =>
    {
        expect(stopVerdict(held("a", "d-copy"), "d-copy", failed)).toEqual({ kind: "release" });
        expect(stopVerdict(held("a", "d-copy", { status: "blocked", block: { kind: "needs_input", reason: "톤?" } }), "d-copy", failed)).toEqual({ kind: "none" });
        expect(stopVerdict(held("a", "d-design"), "d-copy", failed)).toEqual({ kind: "none" });
        expect(stopVerdict(task("a", { status: "done", assignee: { type: "instance", instanceId: "d-copy" } }), "d-copy", failed)).toEqual({ kind: "none" });
    });

    it("사람이 담당자의 세션을 멈추면 작업은 담당자를 둔 채 사람의 확인을 기다리는 막힘이 된다 — 사람이 풀 때까지 다른 에이전트에게 맡기지 않게", () =>
    {
        expect(stopVerdict(held("a", "d-copy"), "d-copy", { stop: "interrupted", report: false })).toEqual({ kind: "block", block: { kind: "awaiting_approval", reason: "담당하던 세션을 사람이 멈췄어요." } });
        expect(stopVerdict(held("a", "d-copy", { status: "blocked", block: { kind: "needs_input", reason: "톤?" } }), "d-copy", { stop: "interrupted", report: false })).toEqual({ kind: "none" });
    });

    it("보고로 시작한 턴이 실패하거나 멈춰도 그 작업의 담당은 그대로다 — 작업을 하던 턴이 아니라서", () =>
    {
        expect(stopVerdict(held("branch", "d-lead"), "d-lead", { stop: "failed", report: true })).toEqual({ kind: "none" });
        expect(stopVerdict(held("branch", "d-lead"), "d-lead", { stop: "interrupted", report: true })).toEqual({ kind: "none" });
    });
});
