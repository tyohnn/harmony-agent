import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { blankConfig, channelTopic, sessionTopic, stopTopic, TASK_WATCH_CONSUMER, taskTopic, threadTopic, type Task } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import { channelInfo, threadLines } from "./channel-context";
import type { KernelConfig } from "./config";
import { createAgent, hire } from "./instances";
import { tickClock } from "./scheduler";
import { interruptSession } from "./turn-controls";
import type { ToolCaller, ToolOutcome } from "./system-tools/registry";
import { recordStoppedTurn } from "./task-stops";
import { watchTasks } from "./task-watch";
import { actOnTask, createProjectTask } from "./tasks";
import { callTool, eventsIn, mentionedIn, openBoard, saidIn, taskOf, threadSessionsOf, type Board } from "./testing/board";
import { tempRoot, type TempRoot } from "./testing/root";

/**
 * 작업 감시자의 시나리오(2026-11-23, `docs/research/프로젝트-보드-계획.md` 「단계」 3). 조직의 로그를 따라가는 감시자가 준비된 할 일을 에이전트에게 맡기고,
 * 정리된 자식을 부모의 담당자에게 보고하는 흐름을 메모리 DB 와 옛 녹화의 재생으로 잰다. 누구를 고르는지의 판정 하나하나는 도메인의 `task-watch.test.ts` 가 잰다.
 *
 * 프로젝트마다 코디네이터(하모니 자리) · 카피 · 디자인 · 리드가 있다. 「실행됐다」는 그 세션에 그 말이 사람의 메시지(`user.said`)로 섰다는 뜻이다.
 * 녹화가 있는 말(`REPLIES`)로 실행된 턴은 그 답으로 끝난다.
 */
/** 장면 하나의 한도. 작업 감시자가 세션을 여럿 열어 CI 처럼 바쁜 기계에서는 기본 5초를 넘긴다 */
const SCENE_TIMEOUT = 30_000;

const REPLIES = [
    { prompt: "가을 카피 세 줄을 써 줘", result: "카피 세 줄을 썼어요." },
    { prompt: "시안을 봐 줘", result: "봤어요." },
    { prompt: "카피를 검토해 줘", result: "검토했어요." },
    { prompt: "랜딩 개편", result: "개편을 이끌게요." },
    { prompt: "배너 만들기", result: "배너를 만들었어요." },
    { prompt: "로고 다듬기", result: "로고를 다듬었어요." },
];

let temp: TempRoot;
let config: KernelConfig;
const cast = { harmony: "", copy: "", design: "", lead: "" };

const deploy = async (name: string): Promise<string> => (await hire((await createAgent(blankConfig(name), config)).id, { name }, config))?.id ?? "";

const call = async (name: string, input: Readonly<Record<string, unknown>>, caller: ToolCaller): Promise<ToolOutcome> => callTool(config, name, input, caller);

const said = async (sessionId: string): Promise<ReadonlyArray<Extract<SessionEvent, { kind: "user.said" }>>> => saidIn(config, sessionId);

const taskNow = async (id: string): Promise<Task | undefined> => config.store.getTask(config.tenantId, id);

/** 새 프로젝트. 에이전트도 장면마다 새로 고용한다(동시 진행이 장면을 넘어 쌓이지 않게) */
const board = async (name: string): Promise<Board> =>
{
    cast.copy = await deploy("카피");
    cast.design = await deploy("디자인");
    cast.lead = await deploy("리드");

    return openBoard(config, name, { coordinator: cast.harmony, invitees: [cast.copy, cast.design, cast.lead] });
};

/** 하모니가 뿌리를 만들어 담당한다 */
const goal = async (b: Board): Promise<string> =>
{
    const id = taskOf(await call("task.create", { title: "가을 캠페인" }, b.channel)).id;

    expect((await call("task.claim", { task: id }, b.channel)).ok).toBe(true);

    return id;
};

/** 리드가 담당 후보 없는 뿌리 「랜딩 개편」을 스스로 담당한 작업 스레드 세션. 그 아래 자식의 보고를 받는 자리다 */
const ledBranch = async (b: Board): Promise<{ readonly branch: string; readonly lead: ToolCaller }> =>
{
    const branch = taskOf(await call("task.create", { title: "랜딩 개편" }, b.channel)).id;
    const thread = taskOf(await call("task.claim", { task: branch }, await mentionedIn(config, b.scope, cast.lead))).thread ?? "";

    return { branch, lead: { sessionId: (await threadSessionsOf(config, thread))[0]?.id ?? "", instanceId: cast.lead } };
};

/** 그 작업의 담당자가 작업 스레드에서 연 세션 */
const assigneeSession = async (taskId: string): Promise<ToolCaller> =>
{
    const task = await taskNow(taskId);
    const instanceId = task?.assignee?.type === "instance" ? task.assignee.instanceId : "";
    const session = (await config.store.listSessions(config.tenantId, { threadIds: [task?.threadId ?? ""], instanceId }))[0];

    return { sessionId: session?.id ?? "", instanceId };
};

/** 승인을 묻고 기다리는 녹화 한 턴. 사람이 멈출 때까지 턴이 실행되는 중으로 남는다 */
const ASKING = "배포를 준비해 줘";

const askingRecording = (): string =>
    [
        { kind: "header", version: 1, prompt: ASKING, model: "m", recordedAt: "2026-11-05T00:00:00.000Z", sdkVersion: "0" },
        { kind: "event", at: 1, event: { kind: "user.said", text: ASKING } },
        { kind: "event", at: 2, event: { kind: "tool.called", toolUseId: "edit-1", name: "Edit", input: { file_path: "README.md" } } },
        { kind: "event", at: 3, event: { kind: "permission.asked", requestId: "ask-1", toolUseId: "edit-1", toolName: "Edit", input: { file_path: "README.md" } } },
        { kind: "event", at: 4, event: { kind: "tool.returned", toolUseId: "edit-1", output: "고쳤어요", isError: false } },
        { kind: "event", at: 5, event: { kind: "session.finished", subtype: "success", isError: false, costUsd: 0.001, durationMs: 4, turns: 1, usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, result: "준비했어요." } },
    ].map((line) => JSON.stringify(line)).join("\n");

beforeAll(async () =>
{
    temp = tempRoot("kernel-task-watch-", REPLIES);
    writeFileSync(join(temp.root, "recordings", "20261105-000099.jsonl"), `${askingRecording()}\n`);
    config = temp.config;
    cast.harmony = await deploy("하모니");
});

afterAll(() => temp.cleanup());

describe("준비된 할 일", () =>
{
    it("준비된 할 일이 생기면 담당 후보나 쉬고 있는 에이전트가 실행된다", async () =>
    {
        const b = await board("맡기기");
        const root = await goal(b);
        const answered = await call("task.create", { title: "카피 쓰기", brief: "가을 카피 세 줄을 써 줘", parent: root, candidate: "카피" }, b.channel);
        const copy = taskOf(answered);
        const free = taskOf(await call("task.create", { title: "시안 그리기", brief: "시안을 봐 줘", parent: root }, b.channel));

        // 담당 후보가 있으면 그 후보, 없으면 쉬고 있는 에이전트를 명부 차례로(카피는 이미 진행 중이라 디자인이다)
        expect(await taskNow(copy.id)).toMatchObject({ status: "in_progress", assignee: { type: "instance", instanceId: cast.copy } });
        expect(await taskNow(free.id)).toMatchObject({ status: "in_progress", assignee: { type: "instance", instanceId: cast.design } });

        // 담당하기와 같이 하모니의 이름으로 작업 스레드가 열리고 그 에이전트의 세션이 브리프로 실행된다. 하모니의 이 턴은 사람이 말하지 않은 턴이라 사람 없는 턴이다
        const opened = await assigneeSession(copy.id);

        expect((await said(opened.sessionId))[0]).toMatchObject({ text: "가을 카피 세 줄을 써 줘", relay: { via: "task.claim", from: { instanceId: cast.harmony } } });
        expect((await said(opened.sessionId))[0]?.relay).not.toHaveProperty("onBehalfOf");
        // 하모니는 고르지 않는다. 뿌리는 하모니가 채널 세션에서 이끈다
        expect(await config.store.listSessions(config.tenantId, { instanceId: cast.harmony, threadIds: [(await taskNow(free.id))?.threadId ?? ""] })).toEqual([]);
        // 만들기의 답도 감시자가 맡긴 지금의 작업이다
        expect(answered).toMatchObject({ ok: true, data: { task: { status: "in_progress", assignee: "카피" } } });
    }, SCENE_TIMEOUT);

    it("사람이 시킨 쓰기로 준비된 할 일은 감시자가 맡긴 작업 스레드의 첫 턴도 그 사람이 있는 턴이고, 사람 없는 쓰기로 준비된 것만 사람 없는 턴이다 — 사람이 시킨 일의 「늘 묻기」 도구를 그 사람에게 묻게", async () =>
    {
        const member = (await config.store.listMembers(config.tenantId))[0];
        const person = { userId: member?.userId ?? "", name: member?.name ?? "" };
        const firstSaid = async (taskId: string): Promise<Extract<SessionEvent, { kind: "user.said" }> | undefined> => (await said((await assigneeSession(taskId)).sessionId))[0];

        cast.copy = await deploy("카피");
        cast.design = await deploy("디자인");
        cast.lead = await deploy("리드");

        // ① 사람이 하모니에게 말한 턴에서 하모니가 담당 후보 단 작업을 만들었다
        const b = await openBoard(config, "사람이 시킨 일", { coordinator: cast.harmony, invitees: [cast.copy, cast.design, cast.lead] }, person);
        const root = await goal(b);
        const asked = taskOf(await call("task.create", { title: "카피 쓰기", brief: "가을 카피 세 줄을 써 줘", parent: root, candidate: "카피" }, b.channel)).id;

        expect((await firstSaid(asked))?.relay).toMatchObject({ via: "task.claim", onBehalfOf: person });

        // ② 사람이 보드에서 만들었다(사람의 창구와 같은 길)
        const board = await createProjectTask(b.scope.projectId, { title: "시안 그리기", brief: "시안을 봐 줘", parentId: root, candidateId: cast.design }, { type: "user", userId: person.userId }, { ...config, principal: { kind: "person", userId: person.userId, role: "owner", name: person.name } });
        const boardTask = board.kind === "ok" ? board.task.id : "";

        expect((await firstSaid(boardTask))?.relay).toMatchObject({ onBehalfOf: { userId: person.userId } });

        // ③ 사람 없는 쓰기(시계)로 준비된 할 일은 사람 없는 턴이다
        const quiet = await config.store.createTask(config.tenantId, { id: randomUUID(), projectId: b.scope.projectId, parentId: root, title: "배너 만들기", candidateId: cast.lead, createdBy: { type: "instance", instanceId: cast.harmony }, now: new Date().toISOString() });

        await tickClock(config);
        expect((await firstSaid(quiet?.id ?? ""))?.relay).not.toHaveProperty("onBehalfOf");
    }, SCENE_TIMEOUT);

    it("앞선 작업이 완료되면 기다리던 할 일이 준비되어 그 담당 후보가 실행된다 — 준비는 task.ready 로 남지 않아 앞선 작업의 task.done 에서 다시 읽는다", async () =>
    {
        const b = await board("기다림");
        const root = await goal(b);
        const before = taskOf(await call("task.create", { title: "카피 쓰기", brief: "가을 카피 세 줄을 써 줘", parent: root, candidate: "카피" }, b.channel)).id;
        const after = taskOf(await call("task.create", { title: "검토", brief: "카피를 검토해 줘", parent: root, needs: [before], candidate: "리드" }, b.channel)).id;

        expect(await taskNow(after)).toMatchObject({ status: "todo" });

        expect((await call("task.complete", { task: before, result: "카피 세 줄" }, await assigneeSession(before))).ok).toBe(true);

        expect(await taskNow(after)).toMatchObject({ status: "in_progress", assignee: { type: "instance", instanceId: cast.lead } });
        expect((await said((await assigneeSession(after)).sessionId))[0]).toMatchObject({ text: "카피를 검토해 줘", relay: { via: "task.claim" } });
    }, SCENE_TIMEOUT);

    it("담당 후보가 없는 뿌리 작업은 맡기지 않고, 일시 중지한 에이전트는 실행하지 않는다 — 뿌리는 하모니가 이끌고, 쉬게 한 에이전트는 사람 없이 깨우지 않는다", async () =>
    {
        const b = await board("뿌리와 쉼");
        const loose = taskOf(await call("task.create", { title: "카피 쓰기" }, b.channel)).id;

        await config.store.updateAgentInstance(config.tenantId, cast.copy, { status: "paused" }, new Date().toISOString());

        const root = await goal(b);
        const paused = taskOf(await call("task.create", { title: "카피 쓰기", parent: root, candidate: "카피" }, b.channel)).id;

        expect(await taskNow(loose)).toMatchObject({ status: "todo" });
        expect(await taskNow(paused)).toMatchObject({ status: "todo" });
        expect(await config.store.listSessions(config.tenantId, { instanceId: cast.copy })).toEqual([]);
    }, SCENE_TIMEOUT);

    it("감시자가 담당시킨 에이전트가 담당을 놓고 끝나도 같은 할 일로 그 에이전트를 다시 실행하지 않는다 — 사람 없는 턴이 스스로를 끝없이 실행하지 않게", async () =>
    {
        const b = await board("놓기");
        const root = await goal(b);
        const id = taskOf(await call("task.create", { title: "카피 쓰기", brief: "가을 카피 세 줄을 써 줘", parent: root, candidate: "카피" }, b.channel)).id;
        const copy = await assigneeSession(id);

        expect((await call("task.release", { task: id }, copy)).ok).toBe(true);
        await watchTasks(config);

        // 담당 후보가 그 작업 스레드에서 이미 일해 보았으므로 감시자는 더 맡기지 않는다. 할 일로 남아 사람이나 부모의 담당자가 정한다
        expect(await taskNow(id)).toMatchObject({ status: "todo" });
        expect(await said(copy.sessionId)).toHaveLength(1);
        expect((await threadSessionsOf(config, (await taskNow(id))?.threadId ?? "")).map((session) => session.instanceId)).toEqual([cast.copy]);

        // 담당 후보가 없는 할 일이면 아직 맡아 보지 않은 쉬고 있는 에이전트에게만 간다
        const free = taskOf(await call("task.create", { title: "배너 만들기", parent: root }, b.channel)).id;
        const first = await assigneeSession(free);

        expect((await call("task.release", { task: free }, first)).ok).toBe(true);
        await watchTasks(config);

        expect((await taskNow(free))?.assignee).not.toEqual({ type: "instance", instanceId: first.instanceId });
        expect(await said(first.sessionId)).toHaveLength(1);
    }, SCENE_TIMEOUT);

    it("시계가 저장된 커서 뒤의 작업 이벤트를 이어 넘긴다 — 빠른 길이 넘기기 전에 프로세스가 멈춰도 할 일이 맡겨진다", async () =>
    {
        const b = await board("시계");
        const root = await goal(b);
        // 커널의 길을 지나지 않고 DB 에 바로 쓴다(빠른 길이 돌지 않은 것과 같다)
        const created = await config.store.createTask(config.tenantId, { id: randomUUID(), projectId: b.scope.projectId, parentId: root, title: "로고 다듬기", candidateId: cast.design, createdBy: { type: "instance", instanceId: cast.harmony }, now: new Date().toISOString() });

        expect(await taskNow(created?.id ?? "")).toMatchObject({ status: "todo" });

        const ticked = await tickClock(config);

        expect(ticked.tasks).toBeGreaterThanOrEqual(1);
        expect(await taskNow(created?.id ?? "")).toMatchObject({ status: "in_progress", assignee: { type: "instance", instanceId: cast.design } });
    }, SCENE_TIMEOUT);
});

describe("정리된 자식의 보고", () =>
{
    it("자식이 완료 · 실패 · 취소되면 부모의 담당자가 실행되고, 스스로 취소한 자식은 스스로에게 알리지 않는다 — 한 번의 정리에 보고는 하나다", async () =>
    {
        const b = await board("정리");
        const { branch, lead } = await ledBranch(b);
        const person = { type: "user", userId: (await config.store.listMembers(config.tenantId))[0]?.userId ?? "" } as const;
        const reports = async (): Promise<ReadonlyArray<string>> => (await said(lead.sessionId)).filter((each) => each.relay?.via === "coordinator.send").map((each) => each.text);
        // 감시자가 쉬고 있는 카피 · 디자인에게 맡긴 자식을 사람과 리드가 하나씩 취소한다
        const byPerson = taskOf(await call("task.create", { title: "배너 만들기", parent: branch }, lead)).id;
        const bySelf = taskOf(await call("task.create", { title: "로고 다듬기", parent: branch }, lead)).id;

        expect((await actOnTask(byPerson, { kind: "cancel" }, person, config)).kind).toBe("ok");
        expect((await call("task.cancel", { task: bySelf }, lead)).ok).toBe(true);

        await vi.waitFor(async () => expect(await reports()).toEqual(["「배너 만들기」 작업이 취소됐어요."]));
        await watchTasks(config);
        expect(await reports()).toEqual(["「배너 만들기」 작업이 취소됐어요."]);
    }, SCENE_TIMEOUT);

    it("같은 작업 이벤트를 두 번 넘겨도 담당하기와 보고는 한 번만 실행된다 — 작업의 버전과 로그 번호로 거른다", async () =>
    {
        const b = await board("두 번");
        const { branch, lead } = await ledBranch(b);
        const before = (await config.store.readTenantEvents(config.tenantId, 0, 1)).head;
        const child = taskOf(await call("task.create", { title: "배너 만들기", parent: branch, candidate: "디자인" }, lead)).id;
        const design = await assigneeSession(child);
        const person = { type: "user", userId: (await config.store.listMembers(config.tenantId))[0]?.userId ?? "" } as const;

        expect((await actOnTask(child, { kind: "cancel" }, person, config)).kind).toBe("ok");
        await vi.waitFor(async () => expect((await said(lead.sessionId)).filter((each) => each.text === "「배너 만들기」 작업이 취소됐어요.")).toHaveLength(1));

        // 다른 서버의 시계가 같은 이벤트를 늦게 다시 넘긴 것과 같다
        const cursor = await config.store.readLogCursor(TASK_WATCH_CONSUMER, config.tenantId);

        await config.store.advanceLogCursor(TASK_WATCH_CONSUMER, config.tenantId, cursor, before);
        await watchTasks(config);

        expect((await said(lead.sessionId)).filter((each) => each.text === "「배너 만들기」 작업이 취소됐어요.")).toHaveLength(1);
        expect(await said(design.sessionId)).toHaveLength(1);
        expect(await threadSessionsOf(config, (await taskNow(child))?.threadId ?? "")).toHaveLength(1);
    }, SCENE_TIMEOUT);
});

describe("멈춘 세션", () =>
{
    it("담당한 세션이 실패하면 작업은 할 일로 돌아가고 스레드에 그 이유가 남는다", async () =>
    {
        const b = await board("실패");
        const root = await goal(b);
        // 녹화가 없는 브리프라 감시자가 실행한 디자인의 턴은 곧 실패한다
        const id = taskOf(await call("task.create", { title: "로고 그리기", brief: "로고를 그려 줘", parent: root, candidate: "디자인" }, b.channel)).id;
        const thread = (await taskNow(id))?.threadId ?? "";
        const design = (await threadSessionsOf(config, thread))[0]?.id ?? "";

        await vi.waitFor(async () => expect(await taskNow(id)).toMatchObject({ status: "todo" }), { timeout: 10_000 });
        expect(await taskNow(id)).not.toHaveProperty("assignee");
        await vi.waitFor(async () => expect((await eventsIn(config, design)).find((event) => event.kind === "task.stopped")).toMatchObject({ taskId: id, outcome: "released", reason: "담당하던 세션이 오류로 멈췄어요." }));

        const root2 = await config.store.getChannelMessage(config.tenantId, thread);
        const info = await channelInfo(b.scope, config);
        const lines = root2 === undefined || info === undefined ? [] : await threadLines(root2, info, config);

        expect(lines.at(-1)).toMatchObject({ role: "notice", text: "「로고 그리기」 작업을 할 일로 돌렸어요. 담당하던 세션이 오류로 멈췄어요." });
        // ⚠ 실패한 턴의 날것 오류(녹화가 없다는 글)는 다음 담당자의 브리핑에도, 사람이 보는 알림에도 싣지 않는다. 서버 기록에만 남는다
        expect(JSON.stringify(lines)).not.toContain("녹화");
        // 실패한 에이전트는 그 작업 스레드에 세션이 있어 감시자가 같은 할 일로 다시 실행하지 않는다
        await watchTasks(config);
        expect(await said(design)).toHaveLength(1);
        expect(await taskNow(id)).toMatchObject({ status: "todo" });
    }, SCENE_TIMEOUT);

    it("보고를 받은 부모 담당자의 턴이 실패해도 그 부모 작업의 담당은 그대로다 — 작업을 하던 턴이 아니라서", async () =>
    {
        const b = await board("보고 실패");
        const { branch, lead } = await ledBranch(b);
        const child = taskOf(await call("task.create", { title: "배너 만들기", parent: branch, candidate: "카피" }, lead)).id;

        // 작업 스레드 밖에서 끝내 끝남 알림이 리드의 작업 스레드 세션에 보고로 간다. 그 턴은 녹화가 없어 실패한다
        expect((await actOnTask(child, { kind: "complete", result: "배너 하나" }, { type: "instance", instanceId: cast.copy }, config)).kind).toBe("ok");
        await vi.waitFor(async () => expect((await eventsIn(config, lead.sessionId)).some((event) => event.kind === "session.failed")).toBe(true), { timeout: 10_000 });
        await watchTasks(config);

        expect(await taskNow(branch)).toMatchObject({ status: "in_progress", assignee: { type: "instance", instanceId: cast.lead } });
        expect((await eventsIn(config, lead.sessionId)).some((event) => event.kind === "task.stopped")).toBe(false);
    }, SCENE_TIMEOUT);

    it("사람이 담당한 세션을 멈추면 작업은 담당자를 둔 채 사람의 확인을 기다리는 막힘이 되고, 사람이 풀 때까지 감시자가 다른 에이전트에게 맡기지 않는다", async () =>
    {
        const b = await board("멈추기");
        const root = await goal(b);
        const id = taskOf(await call("task.create", { title: "배포 준비", brief: ASKING, parent: root }, b.channel)).id;
        const first = await assigneeSession(id);
        const person = { type: "user", userId: (await config.store.listMembers(config.tenantId))[0]?.userId ?? "" } as const;

        await vi.waitFor(async () => expect((await eventsIn(config, first.sessionId)).some((event) => event.kind === "permission.asked")).toBe(true));
        expect(await interruptSession(first.sessionId, config)).toBe(true);

        await vi.waitFor(async () => expect((await eventsIn(config, first.sessionId)).find((event) => event.kind === "task.stopped")).toMatchObject({ outcome: "blocked", reason: "담당하던 세션을 사람이 멈췄어요." }));
        await watchTasks(config);
        expect(await taskNow(id)).toMatchObject({ status: "blocked", block: { kind: "awaiting_approval", reason: "담당하던 세션을 사람이 멈췄어요." }, assignee: { type: "instance", instanceId: first.instanceId } });
        expect((await threadSessionsOf(config, (await taskNow(id))?.threadId ?? "")).map((session) => session.instanceId)).toEqual([first.instanceId]);

        // 사람이 풀면 같은 담당자가 그 작업 스레드에서 잇는다
        expect((await actOnTask(id, { kind: "unblock" }, person, config)).kind).toBe("ok");
        await vi.waitFor(async () => expect((await said(first.sessionId)).at(-1)).toMatchObject({ text: "막힘이 풀렸어요. 이어서 해 주세요." }));
        expect(await taskNow(id)).toMatchObject({ status: "in_progress", assignee: { type: "instance", instanceId: first.instanceId } });
    }, SCENE_TIMEOUT);

    it("같은 멈춘 턴의 turn.stopped 가 두 번 쌓여도 작업은 한 번만 바뀌고 알림도 한 번 선다 — 워크플로의 멈추기와 턴의 정리가 함께 알려도", async () =>
    {
        const b = await board("두 번 멈춤");
        const root = await goal(b);
        const id = taskOf(await call("task.create", { title: "카피 쓰기", brief: "가을 카피 세 줄을 써 줘", parent: root, candidate: "카피" }, b.channel)).id;
        const copy = await assigneeSession(id);
        const thread = (await taskNow(id))?.threadId ?? "";

        await vi.waitFor(async () => expect((await eventsIn(config, copy.sessionId)).some((event) => event.kind === "session.finished")).toBe(true));

        // ⚠ 워크플로의 턴은 멈추기(`interruptRemote`)와 턴의 정리(`settleTurn`)가 같은 멈춘 턴을 함께 알릴 수 있다. 감시자가 넘기기 전에 둘 다 쌓인 것과 같다
        const before = (await config.store.readTenantEvents(config.tenantId, 0, 1)).head;
        const stopped = { kind: "turn.stopped", topics: [sessionTopic(copy.sessionId), threadTopic(thread), channelTopic(b.scope), stopTopic("interrupted")], at: new Date().toISOString() } as const;

        await config.store.appendTenantEvent(config.tenantId, stopped);
        await config.store.appendTenantEvent(config.tenantId, stopped);
        await watchTasks(config);
        // 그 뒤 턴의 정리가 한 번 더 알려도 이미 막힌 작업이라 덧붙지 않는다
        expect(await recordStoppedTurn(copy.sessionId, [{ kind: "user.said", text: "가을 카피 세 줄을 써 줘" }, { kind: "turn.interrupted" }], config)).toBeUndefined();

        const changed = (await config.store.readTenantEvents(config.tenantId, before, 100)).events.filter((event) => event.topics.includes(taskTopic(id)));

        expect(await taskNow(id)).toMatchObject({ status: "blocked", assignee: { type: "instance", instanceId: cast.copy } });
        expect(changed.map((event) => event.kind)).toEqual(["task.blocked"]);
        expect((await eventsIn(config, copy.sessionId)).filter((event) => event.kind === "task.stopped")).toHaveLength(1);
    }, SCENE_TIMEOUT);

    it("막힌 작업은 담당한 세션이 멈춰도 담당을 놓지 않는다 — 풀리면 같은 담당자가 그 작업 스레드에서 잇는다", async () =>
    {
        const b = await board("막힘");
        const root = await goal(b);
        const id = taskOf(await call("task.create", { title: "로고 그리기", brief: ASKING, parent: root, candidate: "카피" }, b.channel)).id;
        const copy = await assigneeSession(id);

        await vi.waitFor(async () => expect((await eventsIn(config, copy.sessionId)).some((event) => event.kind === "permission.asked")).toBe(true));
        expect((await call("task.block", { task: id, kind: "awaiting_approval", reason: "배포 승인이 필요해요" }, copy)).ok).toBe(true);
        expect(await interruptSession(copy.sessionId, config)).toBe(true);

        await vi.waitFor(async () => expect((await eventsIn(config, copy.sessionId)).some((event) => event.kind === "turn.interrupted")).toBe(true));
        await watchTasks(config);
        expect(await taskNow(id)).toMatchObject({ status: "blocked", assignee: { type: "instance", instanceId: cast.copy } });
        expect((await eventsIn(config, copy.sessionId)).some((event) => event.kind === "task.stopped")).toBe(false);
    }, SCENE_TIMEOUT);
});
