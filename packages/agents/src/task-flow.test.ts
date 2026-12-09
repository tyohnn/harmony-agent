import { describe, expect, it } from "vitest";

import { actorOfTask, type AssigneeActor, type Task, type TaskActor } from "./task";
import { downwardWrite, reportTarget, rootTaskCards, taskThreadReplyOf } from "./task-flow";

/**
 * 작업이 누구를 실행하는가(2026-11-23, `docs/research/프로젝트-보드-계획.md` 「소통」). 깨우는 규칙 가운데 판정 하나로 내릴 수 있는 것을 잰다.
 * 세션을 실제로 실행하는 흐름은 커널의 시나리오(`packages/kernel/src/task-board.test.ts`)가 잰다.
 */
const NOW = "2026-11-23T00:00:00.000Z";

const person: TaskActor = { kind: "person", userId: "u-1" };
const harmony: TaskActor = { kind: "harmony", instanceId: "d-harmony" };
const copy: TaskActor = { kind: "agent", instanceId: "d-copy" };
const lead: TaskActor = { kind: "agent", instanceId: "d-lead" };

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

const held = (id: string, by: AssigneeActor, extra: Partial<Task> = {}): Task => task(id, { status: "in_progress", assignee: actorOfTask(by), ...extra });

describe("보고가 가는 곳", () =>
{
    it("보고는 부모의 담당자에게 가고, 뿌리 작업이면 하모니에게 간다 — 보고는 한 방향이다", () =>
    {
        const tasks = [held("root", harmony), held("branch", lead, { parentId: "root", depth: 2 }), held("leaf", copy, { parentId: "branch", depth: 3 })];
        const sessions = [{ sessionId: "s-branch", taskId: "branch", instanceId: "d-lead" }, { sessionId: "s-leaf", taskId: "leaf", instanceId: "d-copy" }];

        expect(reportTarget(tasks[0] ?? task("root"), tasks, "d-harmony", sessions)).toEqual({ kind: "coordinator" });
        expect(reportTarget(tasks[1] ?? task("branch"), tasks, "d-harmony", sessions)).toEqual({ kind: "coordinator" });
        expect(reportTarget(tasks[2] ?? task("leaf"), tasks, "d-harmony", sessions)).toEqual({ kind: "lead", instanceId: "d-lead", sessionId: "s-branch" });
    });

    it("부모를 담당한 에이전트에게 그 작업의 세션이 없으면 하모니가 받는다. 다른 에이전트의 세션 · 다른 작업의 세션은 보지 않는다 — 보고가 갈 곳 없이 사라지지 않는다", () =>
    {
        const tasks = [held("branch", lead), held("leaf", copy, { parentId: "branch", depth: 2 })];
        const others = [{ sessionId: "s-other", taskId: "branch", instanceId: "d-copy" }, { sessionId: "s-else", taskId: "leaf", instanceId: "d-lead" }];

        expect(reportTarget(tasks[1] ?? task("leaf"), tasks, "d-harmony", others)).toEqual({ kind: "coordinator" });
    });

    it("부모의 담당자가 사람이면 보고는 아무도 실행하지 않고, 부모를 아무도 담당하지 않았으면 하모니에게 간다 — 사람은 스레드에서 일하지 않는다", () =>
    {
        const tasks = [held("mine", person), task("open"), held("a", copy, { parentId: "mine", depth: 2 }), held("b", copy, { parentId: "open", depth: 2 })];

        expect(reportTarget(tasks[2] ?? task("a"), tasks, "d-harmony", [])).toEqual({ kind: "person", userId: "u-1" });
        expect(reportTarget(tasks[3] ?? task("b"), tasks, "d-harmony", [])).toEqual({ kind: "coordinator" });
    });
});

describe("아래로 쓰는 말", () =>
{
    it("하모니가 작업 스레드에 쓰는 말은 진행 중이면 일 시키기, needs_input 막힘이면 풀기이고, 그 밖에는 담당자를 실행하지 않는다", () =>
    {
        const root = (extra: Partial<Task>): ReadonlyArray<Task> => [held("root", copy, extra)];
        const of = (tasks: ReadonlyArray<Task>, actor: TaskActor = harmony): ReturnType<typeof downwardWrite> => downwardWrite(tasks[0] ?? task("root"), actor, tasks);

        expect(of(root({}))).toEqual({ kind: "assign" });
        expect(of(root({ status: "blocked", block: { kind: "needs_input", reason: "기준이 필요해요" } }))).toEqual({ kind: "unblock" });
        expect(of(root({ status: "blocked", block: { kind: "awaiting_approval", reason: "결제 승인" } }))).toEqual({ kind: "refused", reason: "approval" });
        expect(of(root({ status: "done", result: "끝" }))).toEqual({ kind: "refused", reason: "finished" });
        expect(of([task("root")])).toEqual({ kind: "refused", reason: "not_started" });
    });

    it("자식 작업의 스레드에 쓰는 것은 부모의 담당자다 — 하모니라도 남이 이끄는 하위 트리의 담당자를 실행하지 않는다", () =>
    {
        const tasks = [held("root", harmony), held("branch", lead, { parentId: "root", depth: 2 }), held("leaf", copy, { parentId: "branch", depth: 3 })];
        const leaf = tasks[2] ?? task("leaf");

        expect(downwardWrite(leaf, harmony, tasks)).toEqual({ kind: "refused", reason: "forbidden" });
        expect(downwardWrite(leaf, lead, tasks)).toEqual({ kind: "assign" });
    });
});

describe("작업 스레드에 쓴 말을 받는 이", () =>
{
    const roster = [{ instanceId: "d-harmony", name: "하모니" }, { instanceId: "d-copy", name: "카피" }, { instanceId: "d-design", name: "디자인" }];
    const coordinator = roster[0];

    it("작업 스레드에 멘션 없이 쓴 말은 담당자만 받는다 — 마지막으로 답한 이가 코디네이터여도", () =>
    {
        const sessions = [{ sessionId: "s-copy", instanceId: "d-copy", at: "1" }, { sessionId: "s-channel", instanceId: "d-harmony", at: "2" }];

        expect(taskThreadReplyOf("이 기준으로 다시 해 줘", roster, sessions, coordinator, "d-copy")).toEqual({ kind: "continue", sessionId: "s-copy", text: "이 기준으로 다시 해 줘" });
        expect(taskThreadReplyOf("이어서 해 줘", roster, [], coordinator, "d-copy")).toEqual({ kind: "start", agent: roster[1], text: "이어서 해 줘" });
    });

    it("사람이 멘션하면 멘션한 에이전트가 받는다 — 멘션은 사람만 한다", () =>
    {
        expect(taskThreadReplyOf("@디자인 시안도 붙여 줘", roster, [], coordinator, "d-copy")).toEqual({ kind: "start", agent: roster[2], text: "시안도 붙여 줘" });
    });
});

describe("채널 본문의 카드", () =>
{
    it("뿌리 작업만 채널 본문의 한 줄 카드가 되고, 최근에 바뀐 것이 뒤에 선다 — 작은 작업은 보드에서만 본다", () =>
    {
        const tasks = [
            held("goal", harmony, { title: "가을 캠페인", updatedAt: "2026-11-23T02:00:00.000Z", threadId: "m-goal" }),
            held("child", copy, { parentId: "goal", depth: 2, updatedAt: "2026-11-23T03:00:00.000Z" }),
            task("later", { title: "겨울 캠페인", updatedAt: "2026-11-23T01:00:00.000Z" }),
        ];

        expect(rootTaskCards(tasks)).toEqual([
            { taskId: "later", title: "겨울 캠페인", status: "todo", at: "2026-11-23T01:00:00.000Z" },
            { taskId: "goal", title: "가을 캠페인", status: "in_progress", at: "2026-11-23T02:00:00.000Z", assignee: { type: "instance", instanceId: "d-harmony" }, threadId: "m-goal" },
        ]);
    });
});
