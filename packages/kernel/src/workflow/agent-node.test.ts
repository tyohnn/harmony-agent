import type { SessionEvent } from "@os-playground/session";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

// ⚠ 시스템 도구 목록을 먼저 읽는다. 다른 커널 모듈을 먼저 읽으면 도구 묶음 사이의 고리가 덜 선 채 읽힌다
import { SYSTEM_TOOLS } from "../system-tools/index";
import { LOCAL_USER, type KernelConfig } from "../config";
import { mentionedIn, openBoard, type Board } from "../testing/board";
import { hireInLedger } from "../testing/fixtures";
import { LIMITS } from "@os-playground/workflows";
import { tempRoot, type TempRoot } from "../testing/root";

import { agentOutcome, agentThreadId, awaitAgentNode, openAgentWait, settleAgentTurn } from "./agent-node";
import type { WorkflowRun } from "./durable";
import { durableRunOf, endWorkflowRun, installWorkflowLauncher } from "./execute";
import { workflow } from "./testing";

/**
 * 워크플로의 에이전트 노드 시나리오(2026-11-27). 노드는 프로젝트의 에이전트에게 스레드를 열어 일을 맡기고, 그 턴이 끝날 때의 답을 코드가 받는다.
 *
 * 조직: 소유자 「나」(프로젝트를 만든 사람이자 실행 주체). 프로젝트에는 코디네이터와 「리서처」가 있다.
 * 실행은 돌리지 않고 열기만 해서(`installWorkflowLauncher`) 노드를 하나씩 몬다. 모델은 부르지 않으므로 맡긴 턴은 테이프가 없어 실패로 끝난다.
 */
let temp: TempRoot;
let me: KernelConfig;

const ME = { userId: LOCAL_USER.id, name: LOCAL_USER.name };

const ok = (outcome: { readonly ok: boolean; readonly message?: string }): void =>
{
    if (!outcome.ok)
    {
        throw new Error(outcome.message);
    }
};

/** 새 프로젝트(코디네이터 · 리서처)에 코드를 올리고 돌리지 않은 실행 하나를 연다 */
const opened = async (name: string): Promise<{ readonly board: Board; readonly researcher: string; readonly run: WorkflowRun }> =>
{
    const coordinator = await hireInLedger(me, `${name} 코디네이터`);
    const researcher = await hireInLedger(me, `${name} 리서처`);
    const board = await openBoard(me, name, { coordinator, invitees: [researcher] }, ME);
    const tool = (verb: string) => SYSTEM_TOOLS.find((candidate) => candidate.name === `workflow.${verb}`);

    ok(await tool("deploy")?.call({ source: workflow(`return await ctx.agent("${name} 리서처", { 주제: "경쟁사" });`) }, board.channel, me) ?? { ok: false, message: "deploy 가 없다" });

    installWorkflowLauncher(async () => undefined);
    const started = await tool("run")?.call({ workflow: "본보기" }, board.channel, me);
    installWorkflowLauncher(undefined);

    if (started === undefined || !started.ok)
    {
        throw new Error("실행을 열지 못했다");
    }

    const id = (started.data.run as { readonly id: string }).id;
    const record = await me.store.getWorkflowRun(me.tenantId, id);
    const run = record === undefined ? undefined : await durableRunOf(record, me);

    if (run === undefined)
    {
        throw new Error("실행을 열지 못했다");
    }

    return { board, researcher, run };
};

const agentNode = (agent: string) => ({ kind: "agent", agent, input: { 주제: "경쟁사" } }) as const;

/** 그 프로젝트 채널에 선 글 */
const rootsIn = async (board: Board) => me.store.listChannelMessages(me.tenantId, board.scope);

/** 그 자리의 기다림이 닫힐 때까지 기다린다 */
const closedWait = async (run: WorkflowRun, index: number) =>
{
    for (let tries = 0; tries < 300; tries += 1)
    {
        const wait = (await me.store.listWorkflowWaits(me.tenantId, run.runId)).find((each) => each.index === index);
        if (wait?.closedAt !== undefined)
        {
            return wait;
        }

        await new Promise((resolve) => setTimeout(resolve, 10));
    }

    throw new Error(`${run.runId} 의 ${index} 자리가 닫히지 않았다`);
};

/** 리서처의 그 스레드 세션에 맡긴 말로 시작한 한 턴. 시험이 턴의 끝을 지어 넘긴다 */
const turnOf = (run: WorkflowRun, index: number, end: ReadonlyArray<SessionEvent>): ReadonlyArray<SessionEvent> =>
    [{ kind: "user.said", text: "맡긴 일", workflow: { runId: run.runId, index } }, ...end];

const finished = (result: string): SessionEvent =>
    ({ kind: "session.finished", subtype: "success", isError: false, costUsd: 0, durationMs: 1, turns: 1, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, result });

/** 턴 없이 에이전트의 기다림 하나를 연다. 끝은 시험이 넘긴다 */
const bareAgentWait = async (run: WorkflowRun, index: number): Promise<void> =>
{
    await me.store.openWorkflowWait(me.tenantId, run.runId, { index, kind: "agent", name: "리서처", now: new Date().toISOString(), deadline: new Date(Date.now() + 3_600_000).toISOString() });
};

beforeAll(() =>
{
    temp = tempRoot("kernel-workflow-agent-");
    me = temp.config;
});

afterEach(() =>
{
    installWorkflowLauncher(undefined);
});

afterAll(() =>
{
    temp.cleanup();
});

describe("워크플로의 에이전트 노드", () =>
{
    it("프로젝트의 에이전트가 아닌 이름이면 스레드를 열지 않고 agent_missing 으로 돌려준다", async () =>
    {
        const { board, run } = await opened("이름");
        const before = (await rootsIn(board)).length;

        const wait = await openAgentWait(run, 0, agentNode("없는 이"));

        expect(agentOutcome(wait?.answer)).toMatchObject({ ok: false, error: { code: "agent_missing" } });
        expect(JSON.stringify(wait?.answer)).toContain("「이름 리서처」");
        expect(await rootsIn(board)).toHaveLength(before);
    });

    it("보관한 고용한 에이전트면 스레드를 열지 않고 inactive 로 돌려준다", async () =>
    {
        const { board, researcher, run } = await opened("보관");
        await me.store.updateAgentInstance(me.tenantId, researcher, { status: "archived" }, new Date().toISOString());
        const before = (await rootsIn(board)).length;

        const wait = await openAgentWait(run, 0, agentNode("보관 리서처"));

        expect(agentOutcome(wait?.answer)).toMatchObject({ ok: false, error: { code: "inactive" } });
        expect(await rootsIn(board)).toHaveLength(before);
    });

    it("코디네이터에게는 맡기지 않고 agent_missing 으로 돌려준다(자기 스레드는 사람이 시작한 턴에서만 연다)", async () =>
    {
        const { board, run } = await opened("코디");
        const before = (await rootsIn(board)).length;

        const wait = await openAgentWait(run, 0, agentNode("코디 코디네이터"));

        expect(agentOutcome(wait?.answer)).toMatchObject({ ok: false, error: { code: "agent_missing" } });
        expect(JSON.stringify(wait?.answer)).not.toContain("「코디 코디네이터」,");
        expect(await rootsIn(board)).toHaveLength(before);
    });

    it("그 에이전트의 이름으로 프로젝트 채널에 뿌리 글을 남기고, 그 아래 스레드 세션을 사람이 없는 턴으로 연다", async () =>
    {
        const { board, researcher, run } = await opened("맡김");

        await openAgentWait(run, 0, agentNode("맡김 리서처"));

        const root = (await rootsIn(board)).find((message) => message.author.type === "instance" && message.author.instanceId === researcher);
        expect(root?.text).toBe("「본보기」 워크플로가 맡긴 일");
        expect(root?.id).toBe(agentThreadId(run, 0));

        const [session] = await me.store.listSessions(me.tenantId, { threadIds: [root?.id ?? ""], instanceId: researcher });
        const events = session === undefined ? [] : (await me.store.readEvents(session.id)).flatMap((entry) => (entry.kind === "event" ? [entry.event] : []));
        const said = events.find((event) => event.kind === "user.said");

        expect(said).toMatchObject({ workflow: { runId: run.runId, index: 0 } });
        expect(said).not.toHaveProperty("by");
    });

    it("맡긴 입력은 말에 넣지 않고 workflow-input.json 으로 붙인다", async () =>
    {
        const { board, researcher, run } = await opened("첨부");

        await openAgentWait(run, 0, agentNode("첨부 리서처"));

        const root = (await rootsIn(board)).find((message) => message.author.type === "instance" && message.author.instanceId === researcher);
        const [session] = await me.store.listSessions(me.tenantId, { threadIds: [root?.id ?? ""], instanceId: researcher });
        const events = session === undefined ? [] : (await me.store.readEvents(session.id)).flatMap((entry) => (entry.kind === "event" ? [entry.event] : []));
        const said = events.find((event) => event.kind === "user.said");

        expect(said?.kind === "user.said" ? said.text : "경쟁사").not.toContain("경쟁사");
        expect(said?.kind === "user.said" ? said.attachments?.map((each) => each.name) : []).toEqual(["workflow-input.json"]);
    });

    it("뿌리 글만 서고 세션을 열지 못한 채 멈춘 자리는 다시 열 때 그 글 아래 세션을 연다", async () =>
    {
        const { board, researcher, run } = await opened("이어");
        await bareAgentWait(run, 0);
        await me.store.addChannelMessage(me.tenantId, { id: agentThreadId(run, 0), channel: board.scope, author: { type: "instance", instanceId: researcher }, text: "「본보기」 워크플로가 맡긴 일", at: new Date().toISOString() });

        await openAgentWait(run, 0, agentNode("이어 리서처"));

        const roots = (await rootsIn(board)).filter((message) => message.author.type === "instance" && message.author.instanceId === researcher);
        expect(roots).toHaveLength(1);
        expect(await me.store.listSessions(me.tenantId, { threadIds: [agentThreadId(run, 0)], instanceId: researcher })).toHaveLength(1);
    });

    it(`한 실행에서 앞 자리의 맡긴 일이 ${LIMITS.agentsAtOnce}개 열려 있으면 스레드를 열지 않고 busy 로 돌려준다`, async () =>
    {
        const { board, run } = await opened("많이");
        for (let index = 0; index < LIMITS.agentsAtOnce; index += 1)
        {
            await bareAgentWait(run, index);
        }
        const before = (await rootsIn(board)).length;

        const wait = await openAgentWait(run, LIMITS.agentsAtOnce, agentNode("많이 리서처"));

        expect(agentOutcome(wait?.answer)).toMatchObject({ ok: false, error: { code: "busy" } });
        expect(await rootsIn(board)).toHaveLength(before);
    });

    it("같은 자리를 다시 열어도 스레드와 세션은 하나다", async () =>
    {
        const { board, researcher, run } = await opened("다시");

        await openAgentWait(run, 0, agentNode("다시 리서처"));
        await openAgentWait(run, 0, agentNode("다시 리서처"));

        const roots = (await rootsIn(board)).filter((message) => message.author.type === "instance" && message.author.instanceId === researcher);
        expect(roots).toHaveLength(1);
        expect(await me.store.listSessions(me.tenantId, { threadIds: roots.map((root) => root.id) })).toHaveLength(1);
    });

    it("그 턴이 끝나면 마지막 답이 코드가 받는 값이 된다", async () =>
    {
        const { board, researcher, run } = await opened("답");
        const thread = await mentionedIn(me, board.scope, researcher);
        await bareAgentWait(run, 1);

        await settleAgentTurn(thread.sessionId, turnOf(run, 1, [finished("경쟁사는 세 곳이에요")]), me);

        const wait = await closedWait(run, 1);
        expect(agentOutcome(wait.answer)).toEqual({ ok: true, value: { text: "경쟁사는 세 곳이에요", thread: thread.messageId } });
    });

    it("그 턴이 실패하거나 멈추면 코드는 agent_failed 를 받고, 실패의 원문은 싣지 않는다", async () =>
    {
        const { board, run } = await opened("실패");
        await bareAgentWait(run, 1);
        await bareAgentWait(run, 2);

        await settleAgentTurn(board.channel.sessionId, turnOf(run, 1, [{ kind: "session.failed", message: "이 말의 테이프가 없어요" }]), me);
        await settleAgentTurn(board.channel.sessionId, turnOf(run, 2, [{ kind: "turn.interrupted" }]), me);

        expect(agentOutcome((await closedWait(run, 1)).answer)).toMatchObject({ ok: false, error: { code: "agent_failed" } });
        expect(agentOutcome((await closedWait(run, 2)).answer)).toMatchObject({ ok: false, error: { code: "agent_failed" } });
        expect(JSON.stringify((await closedWait(run, 1)).answer)).not.toContain("테이프");
    });

    it("맡긴 턴은 실제로 끝나면 그 결과로 기다림을 닫는다(테이프가 없는 턴은 실패로 닫힌다)", async () =>
    {
        const { run } = await opened("실물");

        await openAgentWait(run, 0, agentNode("실물 리서처"));

        expect(agentOutcome((await closedWait(run, 0)).answer)).toMatchObject({ ok: false, error: { code: "agent_failed" } });
    });

    it("1시간 안에 턴이 끝나지 않으면 코드는 timeout 을 받는다", async () =>
    {
        const { run } = await opened("기한");
        const durations: Array<number> = [];

        const outcome = await awaitAgentNode(run, 0, agentNode("기한 리서처"), undefined, async (ms) =>
        {
            durations.push(ms);
        });

        expect(outcome).toMatchObject({ ok: false, error: { code: "timeout" } });
        expect(durations[0]).toBeGreaterThan(3_590_000);
        expect(durations[0]).toBeLessThanOrEqual(3_600_000);
    });

    it("끝난 실행의 자리면 스레드를 열지 않는다", async () =>
    {
        const { board, run } = await opened("끝");
        await endWorkflowRun(run, { kind: "done", output: null });
        const before = (await rootsIn(board)).length;

        expect(await openAgentWait(run, 0, agentNode("끝 리서처"))).toBeUndefined();
        expect(await rootsIn(board)).toHaveLength(before);
    });

    it("그 스레드의 다음 턴은 기다림에 다시 넣지 않는다", async () =>
    {
        const { board, run } = await opened("다음");
        await bareAgentWait(run, 1);

        await settleAgentTurn(board.channel.sessionId, [{ kind: "user.said", text: "사람이 이어 말한 턴" }, finished("다른 답")], me);

        const wait = (await me.store.listWorkflowWaits(me.tenantId, run.runId)).find((each) => each.index === 1);
        expect(wait?.closedAt).toBeUndefined();
    });
});
