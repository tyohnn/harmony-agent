import { describe, expect, it } from "vitest";

import type { Task } from "@os-playground/agents";

import { actorName, boardRows, isUnfinished, openAtFirst, taskBadge, taskHandles, taskOfThread, taskPanel, type BoardTask } from "./board";

const AT = "2026-11-23T01:00:00.000Z";

const task = (id: string, extra: Partial<BoardTask> = {}): BoardTask => ({
    id,
    tenantId: "t1",
    projectId: "p1",
    depth: 1,
    title: id,
    brief: "",
    status: "todo",
    needs: [],
    ordinal: 0,
    revision: 1,
    createdBy: { type: "user", userId: "u1" },
    createdAt: AT,
    updatedAt: AT,
    ...extra,
});

const child = (id: string, parent: Task, extra: Partial<BoardTask> = {}): BoardTask => task(id, { parentId: parent.id, depth: parent.depth + 1, ...extra });

const agent = (instanceId: string) => ({ type: "instance", instanceId }) as const;

const person = (userId: string) => ({ type: "user", userId }) as const;

describe("작업의 상태 라벨", () =>
{
    it("할 일은 앞선 작업이 남았으면 「기다림」이고 아니면 「할 일」이다 — 기다림은 저장하지 않고 보드가 붙인 앞선 작업으로 가른다", () =>
    {
        expect(taskBadge(task("a"))).toEqual({ label: "할 일", tone: "neutral" });
        expect(taskBadge(task("a", { waitingOn: ["b"] }))).toEqual({ label: "기다림", tone: "neutral" });
        expect(taskBadge(task("a", { waitingOn: [] }))).toEqual({ label: "할 일", tone: "neutral" });
    });

    it("진행 중 · 막힘 · 완료 · 실패 · 취소를 우리말로 적고 색으로 가른다. 막힘은 종류에 따라 답이나 승인이 필요하다고 함께 적는다", () =>
    {
        expect(taskBadge(task("a", { status: "in_progress" }))).toEqual({ label: "진행 중", tone: "info" });
        expect(taskBadge(task("a", { status: "blocked", block: { kind: "needs_input", reason: "톤" } }))).toEqual({ label: "막힘", tone: "warning", note: "답이 필요해요" });
        expect(taskBadge(task("a", { status: "blocked", block: { kind: "awaiting_approval", reason: "예산" } }))).toEqual({ label: "막힘", tone: "warning", note: "승인이 필요해요" });
        expect(taskBadge(task("a", { status: "done" }))).toEqual({ label: "완료", tone: "success" });
        expect(taskBadge(task("a", { status: "failed" }))).toEqual({ label: "실패", tone: "danger" });
        expect(taskBadge(task("a", { status: "canceled" }))).toEqual({ label: "취소", tone: "neutral" });
    });

    it("담당자 · 담당 후보는 이름으로 부르고, 조직에서 빠져 이름을 모르면 사람 · 에이전트로 부른다 — 번호를 화면에 보이지 않게", () =>
    {
        const names = { u1: "김지수", a1: "카피" };

        expect(actorName(person("u1"), names)).toBe("김지수");
        expect(actorName(agent("a1"), names)).toBe("카피");
        expect(actorName(person("u9"), names)).toBe("사람");
        expect(actorName(agent("a9"), names)).toBe("에이전트");
        expect(actorName(undefined, names)).toBeUndefined();
    });
});

describe("보드의 작업 트리", () =>
{
    it("끝나지 않은 작업은 할 일 · 진행 중 · 막힘이다 — 보드 탭의 수와 상위 작업으로 고를 수 있는 작업이 같은 판정을 쓴다", () =>
    {
        expect((["todo", "in_progress", "blocked", "done", "failed", "canceled"] as const).filter((status) => isUnfinished(task("a", { status })))).toEqual(["todo", "in_progress", "blocked"]);
    });

    const goal = task("goal", { ordinal: 0 });
    const copy = child("copy", goal, { ordinal: 1, status: "done" });
    const draft = child("draft", goal, { ordinal: 0 });
    const step = child("step", draft);
    const other = task("other", { ordinal: 1 });
    const all = [other, step, copy, draft, goal];

    it("자식은 부모 바로 아래에 형제의 차례(ordinal)대로 서고, 접은 작업의 하위 작업은 서지 않는다", () =>
    {
        expect(boardRows(all, new Set(["goal", "draft"])).map((row) => [row.task.id, row.depth])).toEqual([["goal", 1], ["draft", 2], ["step", 3], ["copy", 2], ["other", 1]]);
        expect(boardRows(all, new Set(["goal"])).map((row) => row.task.id)).toEqual(["goal", "draft", "copy", "other"]);
        expect(boardRows(all, new Set()).map((row) => row.task.id)).toEqual(["goal", "other"]);
    });

    it("줄마다 바로 아래 하위 작업의 수와 그 가운데 끝난 수를 세고, 펴져 있는지를 싣는다", () =>
    {
        const rows = boardRows(all, new Set(["goal"]));

        expect(rows.find((row) => row.task.id === "goal")).toMatchObject({ children: { total: 2, finished: 1 }, open: true });
        expect(rows.find((row) => row.task.id === "draft")).toMatchObject({ children: { total: 1, finished: 0 }, open: false });
        expect(rows.find((row) => row.task.id === "other")).toMatchObject({ children: { total: 0, finished: 0 } });
    });

    it("부모를 보드에서 찾지 못한 작업은 뿌리 자리에 세운다 — 보드에서 사라지지 않게", () =>
    {
        expect(boardRows([child("orphan", task("gone"))], new Set()).map((row) => [row.task.id, row.depth])).toEqual([["orphan", 1]]);
    });

    it("처음에는 하위 작업이 있는 뿌리만 펴고, 주소가 가리키는 작업이 있으면 그 조상을 모두 편다 — 연 작업이 접힌 줄 속에 숨지 않게", () =>
    {
        expect([...openAtFirst(all)].sort()).toEqual(["goal"]);
        expect([...openAtFirst(all, "step")].sort()).toEqual(["draft", "goal"]);
        expect([...openAtFirst(all, "nope")].sort()).toEqual(["goal"]);
    });
});

describe("사람의 손잡이", () =>
{
    const kinds = (handles: ReturnType<typeof taskHandles>): ReadonlyArray<string> => [handles.primary?.kind ?? "-", ...handles.more.map((handle) => handle.kind)];

    it("보기만 하는 사람(프로젝트를 만든 사람이 아닌 조직원)에게는 어떤 손잡이도 서지 않는다", () =>
    {
        const todo = task("a");

        expect(taskHandles(todo, [todo], false)).toEqual({ more: [] });
    });

    it("할 일은 담당하기가 앞에 서고 취소하기가 뒤에 선다. 앞선 작업이 남은 할 일(기다림)에는 담당하기가 서지 않는다", () =>
    {
        const before = task("before");
        const waiting = task("w", { needs: ["before"], waitingOn: ["before"] });
        const ready = task("r");

        expect(kinds(taskHandles(ready, [ready], true))).toEqual(["claim", "cancel"]);
        expect(kinds(taskHandles(waiting, [before, waiting], true))).toEqual(["-", "cancel"]);
    });

    it("진행 중은 완료하기가 앞에 서고 결과 한 줄을 묻는다. 끝나지 않은 하위 작업이 있으면 완료하기가 서지 않는다 — 완료는 담당자의 검토다", () =>
    {
        const running = task("p", { status: "in_progress", assignee: agent("a1") });
        const open = child("c", running);

        expect(taskHandles(running, [running], true).primary).toEqual({ kind: "complete", label: "완료하기", ask: "result" });
        expect(kinds(taskHandles(running, [running], true))).toEqual(["complete", "release", "fail", "cancel"]);
        expect(taskHandles(running, [running], true).more.map((handle) => handle.label)).toEqual(["담당 해제하기", "실패로 끝내기", "취소하기"]);
        expect(kinds(taskHandles(running, [running, open], true))).toEqual(["-", "release", "fail", "cancel"]);
    });

    it("답이 필요해 막힌 작업은 「답하기」가 앞에 서고 담당자에게 갈 답을 묻는다. 승인이 필요하면 「승인하기」이고 묻지 않는다", () =>
    {
        const input = task("i", { status: "blocked", assignee: agent("a1"), block: { kind: "needs_input", reason: "톤" } });
        const approval = task("o", { status: "blocked", assignee: agent("a1"), block: { kind: "awaiting_approval", reason: "예산" } });

        expect(taskHandles(input, [input], true).primary).toEqual({ kind: "unblock", label: "답하기", ask: "answer" });
        expect(taskHandles(approval, [approval], true).primary).toEqual({ kind: "unblock", label: "승인하기" });
        expect(kinds(taskHandles(input, [input], true))).toEqual(["unblock", "release", "cancel"]);
    });

    it("끝난 작업(완료 · 실패 · 취소)에는 다시 열기만 선다", () =>
    {
        for (const status of ["done", "failed", "canceled"] as const)
        {
            const finished = task("f", { status, ...(status === "canceled" ? {} : { assignee: agent("a1") }) });

            expect(kinds(taskHandles(finished, [finished], true))).toEqual(["reopen"]);
        }
    });
});

describe("작업을 연 스레드 패널", () =>
{
    const post = (id: string, threads: ReadonlyArray<{ readonly sessionId: string; readonly instanceId?: string; readonly name: string; readonly updatedAt: string; readonly lines?: ReadonlyArray<unknown> }>) => ({ id, threads });

    it("에이전트가 담당한 작업 스레드면 그 담당자의 세션을 연다. 코디네이터의 줄과 다른 에이전트의 세션은 고르지 않는다", () =>
    {
        const running = task("k", { status: "in_progress", assignee: agent("a1"), threadId: "m1" });
        const posts = [post("m1", [
            { sessionId: "s-lead", instanceId: "h", name: "하모니", updatedAt: "2026-11-23T03:00:00.000Z", lines: [] },
            { sessionId: "s-other", instanceId: "a2", name: "디자인", updatedAt: "2026-11-23T02:00:00.000Z" },
            { sessionId: "s-copy", instanceId: "a1", name: "카피", updatedAt: "2026-11-23T01:00:00.000Z" },
        ])];

        expect(taskPanel(running, posts)).toEqual({ kind: "thread", sessionId: "s-copy", threadId: "m1", agent: "카피" });
    });

    it("담당을 놓아 담당자가 없는 작업 스레드는 그 스레드에서 마지막으로 움직인 세션을 연다", () =>
    {
        const released = task("k", { threadId: "m1" });
        const posts = [post("m1", [
            { sessionId: "s1", instanceId: "a1", name: "카피", updatedAt: "2026-11-23T01:00:00.000Z" },
            { sessionId: "s2", instanceId: "a2", name: "디자인", updatedAt: "2026-11-23T02:00:00.000Z" },
        ])];

        expect(taskPanel(released, posts)).toEqual({ kind: "thread", sessionId: "s2", threadId: "m1", agent: "디자인" });
    });

    it("사람이 담당했거나 스레드가 없거나 스레드에 세션이 아직 없으면 스레드 대신 작업의 내용을 연다", () =>
    {
        const posts = [post("m1", [{ sessionId: "s1", instanceId: "a1", name: "카피", updatedAt: AT }]), post("m2", [])];

        expect(taskPanel(task("k", { status: "in_progress", assignee: person("u1"), threadId: "m1" }), posts)).toEqual({ kind: "content" });
        expect(taskPanel(task("k"), posts)).toEqual({ kind: "content" });
        expect(taskPanel(task("k", { threadId: "m2" }), posts)).toEqual({ kind: "content" });
        expect(taskPanel(task("k", { threadId: "gone" }), posts)).toEqual({ kind: "content" });
    });

    it("「세션」 탭에서 연 세션의 스레드가 작업 스레드면 그 작업을 찾는다. 그냥 스레드면 없다", () =>
    {
        const linked = task("k", { threadId: "m1" });

        expect(taskOfThread([task("x"), linked], "m1")?.id).toBe("k");
        expect(taskOfThread([linked], "m2")).toBeUndefined();
        expect(taskOfThread([linked], undefined)).toBeUndefined();
    });
});
