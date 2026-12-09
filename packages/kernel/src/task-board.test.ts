import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { blankConfig, THREAD_NOTES_CONSUMER, type ChannelScope, type Task } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import { channelFeed, replyInThread } from "./channels";
import type { KernelConfig } from "./config";
import { createAgent, hire } from "./instances";
import type { ToolCaller, ToolOutcome } from "./system-tools/registry";
import { TASK_TOOLS, taskRefusalText } from "./system-tools/task";
import { actOnTask } from "./tasks";
import { watchTasks } from "./task-watch";
import { completeSession } from "./project-sessions";
import { deliverThreadNotes } from "./thread-notes";
import { callTool, mentionedIn, openBoard, saidIn, taskOf, threadSessionsOf, type Board } from "./testing/board";
import { tempRoot, type TempRoot } from "./testing/root";

/**
 * 프로젝트 보드의 시나리오(2026-11-23, `docs/research/프로젝트-보드-계획.md` 「테스트 이름 초안」의 시나리오, 2단계). 작업 도구 · 작업 스레드 · 깨우는 규칙을 잇는 흐름을
 * 메모리 DB 와 옛 녹화의 재생으로 잰다. 판정 하나로 내릴 수 있는 규칙(보고가 가는 곳 · 아래로 쓰는 말 · 받는 이 · 카드)은 도메인의 `task-flow.test.ts` 가 잰다.
 *
 * 프로젝트마다 코디네이터(하모니 자리) · 카피 · 디자인 · 리드가 있다. 「실행됐다」는 그 세션에 그 말이 사람의 메시지(`user.said`)로 섰다는 뜻이다.
 * 세션의 턴은 녹화가 없으면 곧 멈추고, 녹화가 있는 말(아래 `REPLIES`)은 그 답으로 끝난다.
 *
 * 3단계의 작업 감시자(준비된 할 일 맡기기 · 세션이 실패하면 담당 해제)는 `task-watch.test.ts` 가 잰다. 감시자는 담당 후보가 있는 할 일과 자식 작업을 곧바로 맡기므로,
 * 에이전트가 스스로 담당하는 길은 담당 후보가 없는 뿌리 작업(`freeRoot`)으로 잰다.
 */
/** 장면 하나의 한도. 작업 감시자가 세션을 여럿 열어 CI 처럼 바쁜 기계에서는 기본 5초를 넘긴다 */
const SCENE_TIMEOUT = 30_000;

const REPLIES = [
    { prompt: "가을 카피 세 줄을 써 줘", result: "카피 세 줄을 썼어요." },
    { prompt: "시안을 봐 줘", result: "봤어요." },
    // ⚠ 작업 감시자가 맡기거나 담당하기로 실행되는 브리프(제목뿐이면 제목)다. 녹화가 없으면 턴이 실패해 담당이 풀린다(3단계)
    { prompt: "카피 쓰기", result: "카피를 썼어요." },
    { prompt: "시안 그리기", result: "시안을 그렸어요." },
    { prompt: "랜딩 개편", result: "개편을 이끌게요." },
    // ⚠ 풀린 담당자의 다음 턴이다. 담당자가 그 작업을 하던 턴이 실패하면 감시자가 담당을 놓게 하므로 그 턴도 녹화로 끝낸다(3단계). 보고를 받는 턴은 실패해도 놓지 않는다
    { prompt: "톤을 물어봐 줘", result: "톤을 물었어요.", then: [{ prompt: "밝은 톤으로 써 주세요", result: "밝게 쓸게요." }] },
];

let temp: TempRoot;
let config: KernelConfig;
const cast = { harmony: "", copy: "", design: "", lead: "" };

const deploy = async (name: string): Promise<string> => (await hire((await createAgent(blankConfig(name), config)).id, { name }, config))?.id ?? "";

const call = async (name: string, input: Readonly<Record<string, unknown>>, caller: ToolCaller): Promise<ToolOutcome> => callTool(config, name, input, caller);

const said = async (sessionId: string): Promise<ReadonlyArray<Extract<SessionEvent, { kind: "user.said" }>>> => saidIn(config, sessionId);

const threadSessions = async (threadId: string): Promise<ReadonlyArray<{ readonly id: string; readonly instanceId?: string }>> => threadSessionsOf(config, threadId);

/** 새 프로젝트와 그 코디네이터의 채널 세션. 에이전트도 장면마다 새로 고용한다(동시 진행 3개가 장면을 넘어 쌓이지 않게) */
const board = async (name: string): Promise<Board> =>
{
    cast.copy = await deploy("카피");
    cast.design = await deploy("디자인");
    cast.lead = await deploy("리드");

    return openBoard(config, name, { coordinator: cast.harmony, invitees: [cast.copy, cast.design, cast.lead] });
};

const mentioned = async (scope: ChannelScope, instanceId: string, by?: { readonly userId: string; readonly name: string }): Promise<ToolCaller & { readonly messageId: string }> => mentionedIn(config, scope, instanceId, by);

/** 코디네이터가 뿌리를 만들어 담당하고, 그 아래 자식 하나를 만든다. 자식의 담당 후보는 카피다 */
const goalWithLeaf = async (b: Board, leaf: { readonly title?: string; readonly brief?: string; readonly candidate?: string } = {}): Promise<{ readonly goal: string; readonly leaf: string }> =>
{
    const goal = taskOf(await call("task.create", { title: "가을 캠페인" }, b.channel)).id;

    expect((await call("task.claim", { task: goal }, b.channel)).ok).toBe(true);

    const child = taskOf(await call("task.create", { title: leaf.title ?? "카피 쓰기", brief: leaf.brief ?? "가을 카피 세 줄을 써 줘", parent: goal, candidate: leaf.candidate ?? "카피" }, b.channel)).id;

    return { goal, leaf: child };
};

/**
 * 하모니가 만들고 담당하지 않은 뿌리 작업(담당 후보 없음). 작업 감시자는 담당 후보가 없는 뿌리를 맡기지 않으므로(3단계) 에이전트가 스스로 담당하는 길을 잰다
 */
const freeRoot = async (b: Board, title = "카피 쓰기", brief = "가을 카피 세 줄을 써 줘"): Promise<string> => taskOf(await call("task.create", { title, brief }, b.channel)).id;

const taskNow = async (id: string): Promise<Task | undefined> => config.store.getTask(config.tenantId, id);

beforeAll(async () =>
{
    temp = tempRoot("kernel-task-board-", REPLIES);
    config = temp.config;
    cast.harmony = await deploy("하모니");
});

afterAll(() => temp.cleanup());

describe("보드와 작업 스레드", () =>
{
    it("하모니가 목표를 작업 트리로 만들면 보드와 조직의 로그에 함께 선다", async () =>
    {
        const b = await board("트리");
        const before = (await config.store.readTenantEvents(config.tenantId, 0, 1000)).head;
        const { goal, leaf } = await goalWithLeaf(b);
        const listed = await call("task.list", {}, b.channel);
        const logged = await config.store.readTenantEvents(config.tenantId, before, 1000);

        // ⚠ 담당 후보가 있는 자식은 작업 감시자가 곧바로 그 후보에게 맡긴다(3단계)
        expect(listed.ok && Array.isArray(listed.data.tasks) ? listed.data.tasks : []).toEqual([
            expect.objectContaining({ id: goal, title: "가을 캠페인", status: "in_progress", assignee: "하모니", depth: 1 }),
            expect.objectContaining({ id: leaf, title: "카피 쓰기", status: "in_progress", assignee: "카피", parent: goal, candidate: "카피", depth: 2 }),
        ]);
        expect(logged.events.filter((event) => event.topics.includes(`channel:project:${b.scope.projectId}`) && event.kind.startsWith("task.")).map((event) => event.kind)).toEqual(["task.created", "task.started", "task.created", "task.started"]);
        // ⚠ 하모니가 담당한 뿌리는 스레드를 열지 않는다. 하모니는 채널 세션에서 이끈다
        expect((await taskNow(goal))?.threadId).toBeUndefined();
    }, SCENE_TIMEOUT);

    it("프로젝트의 에이전트가 할 일을 담당하면 커널이 하모니의 이름으로 그 작업의 스레드를 열고, 브리프가 뿌리 글이 된다", async () =>
    {
        const b = await board("담당");
        const leaf = await freeRoot(b);
        const copy = await mentioned(b.scope, cast.copy);
        const claimed = taskOf(await call("task.claim", { task: leaf }, copy));
        const root = await config.store.getChannelMessage(config.tenantId, claimed.thread ?? "");
        const sessions = await threadSessions(claimed.thread ?? "");

        expect(root).toMatchObject({ author: { type: "instance", instanceId: cast.harmony }, text: "카피 쓰기\n\n가을 카피 세 줄을 써 줘" });
        expect(await taskNow(leaf)).toMatchObject({ status: "in_progress", assignee: { type: "instance", instanceId: cast.copy }, threadId: root?.id, createdBy: { type: "instance", instanceId: cast.harmony } });
        expect(sessions.map((session) => session.instanceId)).toEqual([cast.copy]);
        expect((await said(sessions[0]?.id ?? ""))[0]).toMatchObject({ text: "가을 카피 세 줄을 써 줘", relay: { via: "task.claim", from: { instanceId: cast.harmony } } });
        // ⚠ 담당하기를 부른 세션(사람이 멘션한 스레드)에는 아무것도 서지 않는다. 일은 작업 스레드의 세션이 한다
        expect(await said(copy.sessionId)).toHaveLength(1);
        // 담당자의 첫 턴 브리핑이 그 작업과 보고를 받는 이(뿌리 작업이라 하모니)를 싣는다
        await vi.waitFor(async () => expect((await config.store.readEvents(sessions[0]?.id ?? "")).map((entry) => entry.event).find((event) => event.kind === "channel.briefed")).toMatchObject({ text: expect.stringContaining("작업 「카피 쓰기」") }));
        expect((await config.store.readEvents(sessions[0]?.id ?? "")).map((entry) => entry.event).find((event) => event.kind === "channel.briefed")).toMatchObject({ text: expect.stringContaining("보고는 하모니에게 한 방향으로 간다") });
    }, SCENE_TIMEOUT);

    it("사람이 말한 턴에서 담당하면 작업 스레드의 첫 턴은 그 사람이 있는 턴이고, 사람 없는 턴에서 담당하면 사람 없는 턴이다 — 「늘 묻기」 도구를 그 사람에게 묻게", async () =>
    {
        const b = await board("맡긴 사람");
        const leaf = await freeRoot(b);
        const person = { userId: (await config.store.listMembers(config.tenantId))[0]?.userId ?? "", name: "나" };
        const claimed = taskOf(await call("task.claim", { task: leaf }, await mentioned(b.scope, cast.copy, person)));
        const first = (await said((await threadSessions(claimed.thread ?? ""))[0]?.id ?? ""))[0];

        expect(first?.relay).toMatchObject({ via: "task.claim", onBehalfOf: person });

        const other = await freeRoot(b, "시안 그리기", "시안을 봐 줘");
        const unattended = taskOf(await call("task.claim", { task: other }, await mentioned(b.scope, cast.design)));

        expect((await said((await threadSessions(unattended.thread ?? ""))[0]?.id ?? ""))[0]?.relay).not.toHaveProperty("onBehalfOf");
    }, SCENE_TIMEOUT);

    it("작업이 가리키는 스레드가 그 프로젝트의 것이 아니면 다시 쓰지 않고 새 작업 스레드를 연다 — 남의 스레드의 세션을 실행하지 않게", async () =>
    {
        // ⚠ 장면마다 에이전트를 새로 고용하므로 남의 프로젝트를 먼저 세운다
        const elsewhere = await board("남의 프로젝트");
        const stray = await mentioned(elsewhere.scope, cast.copy);
        const b = await board("어긋난 스레드");
        const leaf = await freeRoot(b);
        const before = await taskNow(leaf);

        // 옮긴 계획 줄처럼 다른 프로젝트의 스레드를 가리키는 작업
        await config.store.updateTask(config.tenantId, leaf, before?.revision ?? 0, { threadId: stray.messageId, now: new Date().toISOString() });

        const claimed = taskOf(await call("task.claim", { task: leaf }, await mentioned(b.scope, cast.copy)));

        expect(claimed.thread).not.toBe(stray.messageId);
        expect((await config.store.getChannelMessage(config.tenantId, claimed.thread ?? ""))?.channel).toEqual(b.scope);
        expect(await said(stray.sessionId)).toHaveLength(1);
    }, SCENE_TIMEOUT);

    it("하모니가 그냥 스레드를 작업으로 올리면 그 스레드가 작업 스레드가 된다", async () =>
    {
        const b = await board("올리기");
        const design = await mentioned(b.scope, cast.design);
        const raised = taskOf(await call("task.create", { title: "시안 다듬기", thread: design.messageId }, b.channel));

        expect(await taskNow(raised.id)).toMatchObject({ status: "in_progress", assignee: { type: "instance", instanceId: cast.design }, threadId: design.messageId, depth: 1 });
        expect(await call("task.create", { title: "한 번 더", thread: design.messageId }, b.channel)).toEqual({ ok: false, message: expect.stringContaining("이미 다른 작업의 스레드") });
        expect((await channelFeed(b.scope, config))?.posts.find((post) => post.id === design.messageId)?.task).toEqual({ id: raised.id, status: "in_progress", root: true });
    }, SCENE_TIMEOUT);

    it("담당자가 담당을 놓았다 다시 담당해도 그 스레드의 자기 세션을 다시 실행하지 않는다 — 사람 없이 스스로를 끝없이 실행하지 않게", async () =>
    {
        const b = await board("다시 담당");
        const leaf = await freeRoot(b);
        const claimed = taskOf(await call("task.claim", { task: leaf }, await mentioned(b.scope, cast.copy)));
        const copy = { sessionId: (await threadSessions(claimed.thread ?? ""))[0]?.id ?? "", instanceId: cast.copy };

        // 작업 스레드의 턴 안에서 놓고 다시 담당한다. 끝냈다가 다시 열고 담당해도 같다
        expect((await call("task.release", { task: leaf }, copy)).ok).toBe(true);
        expect(taskOf(await call("task.claim", { task: leaf }, copy)).thread).toBe(claimed.thread);
        expect((await call("task.complete", { task: leaf, result: "카피 세 줄" }, copy)).ok).toBe(true);
        expect((await actOnTask(leaf, { kind: "reopen" }, { type: "instance", instanceId: cast.harmony }, config)).kind).toBe("ok");
        expect(taskOf(await call("task.claim", { task: leaf }, copy)).thread).toBe(claimed.thread);

        expect(await said(copy.sessionId)).toHaveLength(1);
        expect((await threadSessions(claimed.thread ?? "")).map((session) => session.instanceId)).toEqual([cast.copy]);
    }, SCENE_TIMEOUT);

    it("같은 스레드를 둘이 함께 작업으로 올려도 작업 스레드는 하나이고 늦은 쪽은 거절된다 — 한 스레드가 두 작업의 스레드가 되지 않게", async () =>
    {
        const b = await board("함께 올리기");
        const design = await mentioned(b.scope, cast.design);
        const outcomes = await Promise.all([
            call("task.create", { title: "시안 다듬기", thread: design.messageId }, b.channel),
            call("task.create", { title: "시안 다시 다듬기", thread: design.messageId }, b.channel),
        ]);
        const tasks = await config.store.listTasks(config.tenantId, { projectId: b.scope.projectId });

        expect(outcomes.filter((outcome) => outcome.ok)).toHaveLength(1);
        expect(outcomes.find((outcome) => !outcome.ok)).toEqual({ ok: false, message: expect.stringContaining("이미 다른 작업의 스레드") });
        expect(tasks.filter((task) => task.threadId === design.messageId)).toHaveLength(1);
        expect(tasks).toHaveLength(1);
    }, SCENE_TIMEOUT);

    it("작업 스레드에서 thread_done 을 부르면 그 작업의 완료로 세고, 끝나지 않은 자식이 있으면 작업도 스레드도 끝내지 않는다", async () =>
    {
        const b = await board("끝내기");
        const lead = await mentioned(b.scope, cast.lead);
        const branch = taskOf(await call("task.create", { title: "랜딩 개편" }, b.channel)).id;
        const claimed = taskOf(await call("task.claim", { task: branch }, lead));
        const leadSession = (await threadSessions(claimed.thread ?? ""))[0]?.id ?? "";
        const inThread = { sessionId: leadSession, instanceId: cast.lead };

        taskOf(await call("task.create", { title: "카피", parent: branch }, inThread));

        expect(await call("thread.done", { result: "다 했어요" }, inThread)).toEqual({ ok: false, message: expect.stringContaining("끝나지 않은 하위 작업이 있어요. 하위 작업을 끝내거나 취소한 뒤 완료해 주세요.") });
        expect((await config.store.listThreadClosures(config.tenantId, [claimed.thread ?? ""]))).toEqual([]);
    }, SCENE_TIMEOUT);

    it("뿌리 메시지 층을 걷는 동안 세션에도 함께 적는다: 작업 스레드의 세션은 그 작업을 가리키고, 스레드가 끝나면 그 아래 세션도 같은 끝남을 받으며, 사람이 답해 다시 열리면 함께 다시 열린다", async () =>
    {
        const b = await board("양쪽 쓰기");
        const leaf = await freeRoot(b);
        const copy = await mentioned(b.scope, cast.copy);
        const claimed = taskOf(await call("task.claim", { task: leaf }, copy));
        const sessionId = (await threadSessions(claimed.thread ?? ""))[0]?.id ?? "";

        expect(await config.store.getSession(config.tenantId, sessionId)).toMatchObject({ taskId: leaf });
        expect((await config.store.listSessions(config.tenantId, { taskIds: [leaf] })).map((session) => session.id)).toEqual([sessionId]);
        expect((await call("thread.done", { result: "카피 세 줄을 썼어요" }, { sessionId, instanceId: cast.copy })).ok).toBe(true);
        expect((await config.store.getSession(config.tenantId, sessionId))?.closure).toMatchObject({ by: { type: "instance", instanceId: cast.copy }, result: "카피 세 줄을 썼어요" });

        await replyInThread(claimed.thread ?? "", { text: "한 줄만 더 써 줘" }, config);

        expect((await config.store.getSession(config.tenantId, sessionId))?.closure).toBeUndefined();
    }, SCENE_TIMEOUT);

    it("프로젝트의 세션 줄은 채널 세션을 넣지 않고, 작업의 세션은 그 작업을 싣는다. 사람이 「완료하기」를 누르면 끝낸 이는 그 사람이고 결과는 비며, 채널 세션은 완료하지 못한다", async () =>
    {
        const b = await board("세션 줄");
        const leaf = await freeRoot(b);
        const copy = await mentioned(b.scope, cast.copy);
        const claimed = taskOf(await call("task.claim", { task: leaf }, copy));
        const working = (await threadSessions(claimed.thread ?? ""))[0]?.id ?? "";
        const lines = (await channelFeed(b.scope, config))?.sessions ?? [];

        expect(lines.map((line) => line.sessionId).sort()).toEqual([copy.sessionId, working].sort());
        expect(lines.find((line) => line.sessionId === working)).toMatchObject({ agent: "카피", task: { id: leaf, status: "in_progress", root: true } });
        expect(await completeSession(b.channel.sessionId, config)).toEqual({ kind: "missing" });
        expect(await completeSession(copy.sessionId, config)).toMatchObject({ kind: "completed", closure: { by: { type: "user" }, result: "" } });
        expect((await channelFeed(b.scope, config))?.sessions.find((line) => line.sessionId === copy.sessionId)?.closed).toMatchObject({ type: "user", result: "" });
    }, SCENE_TIMEOUT);

    it("하모니가 스레드를 작업으로 올리면 그 스레드의 세션도 그 작업을 가리킨다", async () =>
    {
        const b = await board("올려 묶기");
        const design = await mentioned(b.scope, cast.design);
        const raised = taskOf(await call("task.create", { title: "시안 다듬기", thread: design.messageId }, b.channel));

        expect((await config.store.getSession(config.tenantId, design.sessionId))?.taskId).toBe(raised.id);
    }, SCENE_TIMEOUT);
});

describe("깨우는 규칙", () =>
{
    it("스레드에 쓴 말은 그 스레드의 에이전트만 실행하고, 쓴 이는 실행하지 않는다 — 말이 오가는 고리가 서지 않게", async () =>
    {
        const b = await board("쓴 말");
        const leaf = await freeRoot(b);
        const claimed = taskOf(await call("task.claim", { task: leaf }, await mentioned(b.scope, cast.copy)));
        const copySession = (await threadSessions(claimed.thread ?? ""))[0]?.id ?? "";
        const channelBefore = (await said(b.channel.sessionId)).length;

        // 사람이 작업 스레드에 멘션 없이 남긴 말은 담당자만 받는다
        expect(await replyInThread(claimed.thread ?? "", { text: "톤은 밝게 해 줘" }, config)).toEqual({ kind: "continued", sessionId: copySession });
        // 하모니가 작업 스레드에 쓴 말은 담당자를 실행하고 하모니 자신은 실행하지 않는다
        expect(await call("thread.send", { channel: `project:${b.scope.projectId}`, thread: claimed.thread, text: "마감은 금요일이에요" }, b.channel)).toMatchObject({ ok: true, data: { to: "카피" } });

        await vi.waitFor(async () => expect((await said(copySession)).map((each) => each.text)).toEqual(["가을 카피 세 줄을 써 줘", "톤은 밝게 해 줘", "마감은 금요일이에요"]));
        expect(await said(b.channel.sessionId)).toHaveLength(channelBefore);
        expect((await threadSessions(claimed.thread ?? "")).map((session) => session.instanceId)).toEqual([cast.copy]);
    }, SCENE_TIMEOUT);

    it("담당자가 자기 스레드에 쓴 말은 아무도 실행하지 않는다", async () =>
    {
        const b = await board("자기 말");
        const leaf = await freeRoot(b);
        const claimed = taskOf(await call("task.claim", { task: leaf }, await mentioned(b.scope, cast.copy)));
        const copySession = (await threadSessions(claimed.thread ?? ""))[0]?.id ?? "";

        // 녹화의 답(「카피 세 줄을 썼어요.」)으로 담당자의 턴이 끝난다. 그 답은 스레드에 서기만 한다
        await vi.waitFor(async () => expect((await config.store.readEvents(copySession)).some((entry) => entry.event.kind === "session.finished")).toBe(true));

        expect((await threadSessions(claimed.thread ?? "")).map((session) => session.instanceId)).toEqual([cast.copy]);
        expect(await said(b.channel.sessionId)).toHaveLength(1);
        expect(await said(copySession)).toHaveLength(1);
    }, SCENE_TIMEOUT);

    it("보고는 하모니를 실행하지만, 하모니가 그 스레드에 쓴 말은 막힘을 풀거나 일을 시킬 때만 담당자를 실행한다", async () =>
    {
        const b = await board("보고");
        const leaf = await freeRoot(b, "카피 쓰기", "시안을 봐 줘");
        const claimed = taskOf(await call("task.claim", { task: leaf }, await mentioned(b.scope, cast.copy)));
        const copySession = (await threadSessions(claimed.thread ?? ""))[0]?.id ?? "";
        const copy = { sessionId: copySession, instanceId: cast.copy };

        // 중간 알림(coordinator.send)은 하모니의 채널 세션을 실행하고, 하모니의 답은 그 작업 스레드에 설 뿐이다
        expect((await call("coordinator.send", { text: "초안 하나를 먼저 올렸어요" }, copy)).ok).toBe(true);
        await vi.waitFor(async () => expect((await said(b.channel.sessionId)).at(-1)).toMatchObject({ text: "초안 하나를 먼저 올렸어요", relay: { via: "coordinator.send", threadId: claimed.thread } }));
        await vi.waitFor(async () => expect((await config.store.readEvents(b.channel.sessionId)).filter((entry) => entry.event.kind === "session.finished" || entry.event.kind === "session.failed").length).toBeGreaterThanOrEqual(1));
        expect(await said(copySession)).toHaveLength(1);

        // 끝난 작업의 스레드에는 쓰지 않는다
        await actOnTask(leaf, { kind: "complete", result: "시안을 봤어요" }, { type: "instance", instanceId: cast.copy }, config, { sessionId: copySession });

        expect(await call("thread.send", { channel: `project:${b.scope.projectId}`, thread: claimed.thread, text: "고마워요" }, b.channel)).toEqual({ ok: false, message: expect.stringContaining("끝난 작업") });
        expect(await said(copySession)).toHaveLength(1);
    }, SCENE_TIMEOUT);

    it("담당자가 needs_input 으로 막으면 부모의 담당자가 실행되고, 풀면 담당자가 실행된다", async () =>
    {
        const b = await board("막힘");
        const branch = taskOf(await call("task.create", { title: "랜딩 개편" }, b.channel)).id;
        const branchThread = taskOf(await call("task.claim", { task: branch }, await mentioned(b.scope, cast.lead))).thread ?? "";
        const lead = { sessionId: (await threadSessions(branchThread))[0]?.id ?? "", instanceId: cast.lead };
        const leaf = taskOf(await call("task.create", { title: "카피 쓰기", brief: "톤을 물어봐 줘", parent: branch }, lead)).id;
        // 작업 감시자가 쉬고 있는 카피에게 맡겼다(3단계)
        const leafThread = (await taskNow(leaf))?.threadId ?? "";
        const copy = { sessionId: (await threadSessions(leafThread))[0]?.id ?? "", instanceId: cast.copy };

        expect((await call("task.block", { task: leaf, kind: "needs_input", reason: "톤을 정해 주세요" }, copy)).ok).toBe(true);
        await vi.waitFor(async () => expect((await said(lead.sessionId)).at(-1)).toMatchObject({ text: "「카피 쓰기」 작업이 막혔어요(답이 필요해요): 톤을 정해 주세요", relay: { via: "coordinator.send", threadId: leafThread } }));
        // ⚠ 부모의 담당자가 하모니가 아니라서 하모니는 실행되지 않는다
        expect(await said(b.channel.sessionId)).toHaveLength(1);

        expect((await call("task.unblock", { task: leaf, answer: "밝은 톤으로 써 주세요" }, lead)).ok).toBe(true);
        await vi.waitFor(async () => expect((await said(copy.sessionId)).at(-1)).toMatchObject({ text: "밝은 톤으로 써 주세요", relay: { via: "thread.send", from: { instanceId: cast.lead } } }));
        await vi.waitFor(async () => expect((await config.store.readEvents(copy.sessionId)).filter((entry) => entry.event.kind === "session.finished")).toHaveLength(2));
        expect(await taskNow(leaf)).toMatchObject({ status: "in_progress", assignee: { type: "instance", instanceId: cast.copy } });
    }, SCENE_TIMEOUT);

    it("자식이 완료되거나 실패하면 부모의 담당자에게 알림이 간다", async () =>
    {
        const b = await board("자식 끝");
        const branch = taskOf(await call("task.create", { title: "랜딩 개편" }, b.channel)).id;
        const branchThread = taskOf(await call("task.claim", { task: branch }, await mentioned(b.scope, cast.lead))).thread ?? "";
        const lead = { sessionId: (await threadSessions(branchThread))[0]?.id ?? "", instanceId: cast.lead };
        const done = taskOf(await call("task.create", { title: "카피 쓰기", parent: branch }, lead)).id;
        const failed = taskOf(await call("task.create", { title: "시안 그리기", parent: branch }, lead)).id;
        const copyMention = await mentioned(b.scope, cast.copy);
        const designMention = await mentioned(b.scope, cast.design);

        // 작업 감시자가 쉬고 있는 카피 · 디자인에게 차례로 맡겼다(3단계)
        expect([(await taskNow(done))?.assignee, (await taskNow(failed))?.assignee]).toEqual([{ type: "instance", instanceId: cast.copy }, { type: "instance", instanceId: cast.design }]);
        // 작업 스레드 밖(사람이 멘션한 스레드)에서 끝내면 알림이 곧바로 간다. 작업 스레드 안에서 끝내면 그 턴이 끝날 때 간다
        expect((await call("task.complete", { task: done, result: "카피 세 줄" }, copyMention)).ok).toBe(true);
        expect((await call("task.fail", { task: failed, result: "참고 시안이 없어요" }, designMention)).ok).toBe(true);

        await vi.waitFor(async () => expect((await said(lead.sessionId)).map((each) => each.text)).toEqual(expect.arrayContaining([
            expect.stringContaining("「카피 쓰기」 작업 스레드가 끝났어요(카피).\n결과: 카피 세 줄"),
            expect.stringContaining("「시안 그리기」 작업 스레드가 끝났어요(디자인).\n결과: 실패: 참고 시안이 없어요"),
        ])));
        expect(await said(b.channel.sessionId)).toHaveLength(1);
        // 보고를 받은 리드의 턴은 녹화가 없어 실패하지만, 그 작업을 하던 턴이 아니라 리드는 담당을 놓지 않는다(3단계)
        await vi.waitFor(async () => expect((await config.store.readEvents(lead.sessionId)).some((entry) => entry.event.kind === "session.failed")).toBe(true));
        await watchTasks(config);
        expect(await taskNow(branch)).toMatchObject({ status: "in_progress", assignee: { type: "instance", instanceId: cast.lead } });
    }, SCENE_TIMEOUT);

    it("다른 에이전트의 작업 스레드로 가는 끝남 알림은 같은 로그 이벤트를 두 번 넘겨도 한 번만 선다 — 빠른 길과 시계가 함께 넘겨도 부모의 담당자를 두 번 실행하지 않게", async () =>
    {
        const b = await board("두 번 넘김");
        const branch = taskOf(await call("task.create", { title: "랜딩 개편" }, b.channel)).id;
        const branchThread = taskOf(await call("task.claim", { task: branch }, await mentioned(b.scope, cast.lead))).thread ?? "";
        const lead = { sessionId: (await threadSessions(branchThread))[0]?.id ?? "", instanceId: cast.lead };
        const child = taskOf(await call("task.create", { title: "카피 쓰기", brief: "가을 카피 세 줄을 써 줘", parent: branch, candidate: "카피" }, lead)).id;

        await actOnTask(child, { kind: "claim" }, { type: "instance", instanceId: cast.copy }, config);
        expect(await taskNow(child)).toMatchObject({ status: "in_progress", assignee: { type: "instance", instanceId: cast.copy } });

        const before = (await config.store.readTenantEvents(config.tenantId, 0, 1)).head;

        // 작업 스레드 밖에서 끝내면 thread.closed 가 곧바로 덧붙고 넘어간다
        expect((await actOnTask(child, { kind: "complete", result: "카피 세 줄" }, { type: "instance", instanceId: cast.copy }, config)).kind).toBe("ok");
        const closed = (await config.store.readTenantEvents(config.tenantId, before, 100)).events.find((event) => event.kind === "thread.closed");
        const reports = async (): Promise<number> => (await said(lead.sessionId)).filter((each) => each.text.includes("「카피 쓰기」 작업 스레드가 끝났어요")).length;

        await vi.waitFor(async () => expect(await reports()).toBe(1));

        // 시계가 같은 이벤트를 다시 넘긴다(다른 서버의 시계가 커서를 늦게 읽은 것과 같다)
        const cursor = await config.store.readLogCursor(THREAD_NOTES_CONSUMER, config.tenantId);

        await config.store.advanceLogCursor(THREAD_NOTES_CONSUMER, config.tenantId, cursor, (closed?.seq ?? 1) - 1);
        await deliverThreadNotes(config);

        expect(await reports()).toBe(1);
        expect((await said(lead.sessionId)).find((each) => each.text.includes("「카피 쓰기」"))?.relay).toMatchObject({ via: "coordinator.send", note: `tenant-log:${closed?.seq ?? 0}` });
    }, SCENE_TIMEOUT);

    it("에이전트는 다른 에이전트를 멘션하지 못한다", async () =>
    {
        const b = await board("멘션");
        const leaf = await freeRoot(b);
        const claimed = taskOf(await call("task.claim", { task: leaf }, await mentioned(b.scope, cast.copy)));
        const copy = { sessionId: (await threadSessions(claimed.thread ?? ""))[0]?.id ?? "", instanceId: cast.copy };

        // 하모니가 쓴 말의 멘션은 그 에이전트를 부르지 않는다. 받는 이는 늘 그 작업의 담당자다
        expect(await call("thread.send", { channel: `project:${b.scope.projectId}`, thread: claimed.thread, member: "디자인", text: "@디자인 시안도 봐 줘" }, b.channel)).toMatchObject({ ok: true, data: { to: "카피" } });
        // 담당자가 쓴 보고의 멘션도 하모니만 실행한다
        expect((await call("coordinator.send", { text: "@디자인 시안이 필요해요" }, copy)).ok).toBe(true);

        await vi.waitFor(async () => expect((await said(b.channel.sessionId)).at(-1)).toMatchObject({ text: "@디자인 시안이 필요해요" }));
        expect((await threadSessions(claimed.thread ?? "")).map((session) => session.instanceId)).toEqual([cast.copy]);
        expect(await config.store.listSessions(config.tenantId, { instanceId: cast.design })).toEqual([]);
    }, SCENE_TIMEOUT);

    it("뿌리 작업의 상태가 바뀌면 채널 본문에 한 줄 카드가 선다", async () =>
    {
        const b = await board("카드");
        const { goal, leaf } = await goalWithLeaf(b);
        const cards = async (): Promise<ReadonlyArray<unknown>> => (await channelFeed(b.scope, config))?.taskCards ?? [];

        expect(await cards()).toEqual([expect.objectContaining({ taskId: goal, title: "가을 캠페인", status: "in_progress", assignee: { type: "instance", instanceId: cast.harmony } })]);

        await call("task.claim", { task: leaf }, await mentioned(b.scope, cast.copy));
        expect(await cards()).toEqual([expect.objectContaining({ taskId: goal, status: "in_progress" })]);

        await actOnTask(goal, { kind: "cancel" }, { type: "instance", instanceId: cast.harmony }, config);
        expect(await cards()).toEqual([expect.objectContaining({ taskId: goal, status: "canceled" })]);
    }, SCENE_TIMEOUT);

    it("채널 본문은 코디네이터의 채널 세션이 열린 때를 싣는다 — 화면이 뿌리 작업의 카드를 그 세션의 대화 속 그 때에 끼우게(이벤트의 시각은 열린 때부터 잰다)", async () =>
    {
        const b = await board("열린 때");
        const opened = await config.store.getSession(config.tenantId, b.channel.sessionId);
        const ref = (await channelFeed(b.scope, config))?.channelSession;

        expect(ref).toMatchObject({ sessionId: b.channel.sessionId });
        expect(Date.parse(ref?.startedAt ?? "")).toBe(Date.parse(opened?.header.recordedAt ?? "-"));
    }, SCENE_TIMEOUT);
});

describe("작업 도구의 글", () =>
{
    it("작업 도구는 모두 작업 번호를 사람에게 말하지 말고 제목으로 부르라고 적는다 — 번호는 화면과 도구가 쓰는 값이다", () =>
    {
        expect(TASK_TOOLS.filter((tool) => !tool.description.includes("작업 번호는 사람에게 말하지 않고 제목으로 부른다")).map((tool) => tool.name)).toEqual([]);
    }, SCENE_TIMEOUT);

    it("모르는 거절의 이유는 영문 코드를 싣지 않고 다시 읽으라고만 알린다 — 모델이 사람에게 옮기는 글에 코드가 새지 않게", () =>
    {
        expect(taskRefusalText("thread_lost")).toBe("지금은 할 수 없어요. task_list 로 상태를 다시 읽어 주세요.");
        expect(taskRefusalText("open_children")).toBe("끝나지 않은 하위 작업이 있어요. 하위 작업을 끝내거나 취소한 뒤 완료해 주세요.");
    }, SCENE_TIMEOUT);
});
