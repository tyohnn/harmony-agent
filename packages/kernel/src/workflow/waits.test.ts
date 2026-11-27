import type { WorkflowRun as RunRecord, WorkflowWait } from "@os-playground/agents";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

// ⚠ 시스템 도구 목록을 먼저 읽는다. 다른 커널 모듈을 먼저 읽으면 도구 묶음 사이의 고리가 덜 선 채 읽힌다
import { SYSTEM_TOOLS } from "../system-tools/index";
import { COLLEAGUE_USER } from "../auth/seed";
import { LOCAL_USER, type KernelConfig } from "../config";
import { listInbox } from "../inbox";
import type { ToolCaller, ToolOutcome } from "../system-tools/registry";
import { mentionedIn, openBoard, type Board } from "../testing/board";
import { hireInLedger } from "../testing/fixtures";
import { tempRoot, type TempRoot } from "../testing/root";

import { durableRunOf, executeWorkflowRun, installWorkflowLauncher } from "./execute";
import { workflow } from "./testing";
import { installWorkflowResumer, openWorkflowWait } from "./waits";

/**
 * 승인 · 신호의 시나리오(2026-11-26). 노드가 기다리면 DB 에 기다림이 열리고, 답은 시스템 도구로 들어와 기다리던 노드를 깨운다.
 *
 * 조직: 소유자 「나」(프로젝트를 만든 사람이자 실행 주체)와 구성원 「동료」. 실행은 Workflow 를 넣지 않은 서버처럼 이 프로세스에서 돈다.
 */
let temp: TempRoot;
let me: KernelConfig;

const ME = { userId: LOCAL_USER.id, name: LOCAL_USER.name };
const COLLEAGUE = { userId: COLLEAGUE_USER.id, name: COLLEAGUE_USER.name };

const call = async (name: string, input: Readonly<Record<string, unknown>>, caller: ToolCaller): Promise<ToolOutcome> =>
{
    const tool = SYSTEM_TOOLS.find((candidate) => candidate.name === `workflow.${name}`);
    if (tool === undefined)
    {
        throw new Error(`workflow.${name} 가 없다`);
    }

    return tool.call(input, caller, me);
};

const dataOf = (outcome: ToolOutcome): Readonly<Record<string, unknown>> =>
{
    if (!outcome.ok)
    {
        throw new Error(outcome.message);
    }

    return outcome.data;
};

const messageOf = (outcome: ToolOutcome): string => (outcome.ok ? "" : outcome.message);

/** 새 프로젝트에 코드를 올리고 한 번 실행한다. 나의 턴인 채널 세션과 실행 번호를 돌려준다 */
const started = async (name: string, body: string): Promise<{ readonly board: Board; readonly coordinator: string; readonly runId: string }> =>
{
    const coordinator = await hireInLedger(me, `${name} 코디네이터`);
    const board = await openBoard(me, name, { coordinator, invitees: [] }, ME);

    dataOf(await call("deploy", { source: workflow(body) }, board.channel));

    const run = dataOf(await call("run", { workflow: "본보기" }, board.channel)).run as { readonly id: string };

    return { board, coordinator, runId: run.id };
};

/** 실행에 열린 기다림이 `count` 개 설 때까지 기다린다 */
const waiting = async (runId: string, count: number = 1): Promise<ReadonlyArray<WorkflowWait>> =>
{
    for (let tries = 0; tries < 300; tries += 1)
    {
        const open = (await me.store.listWorkflowWaits(me.tenantId, runId)).filter((wait) => wait.closedAt === undefined);
        if (open.length >= count)
        {
            return open;
        }

        await new Promise((resolve) => setTimeout(resolve, 10));
    }

    throw new Error(`${runId} 에 기다림이 서지 않았다`);
};

/** 실행이 닫힐 때까지 기다린다 */
const settled = async (runId: string): Promise<RunRecord> =>
{
    for (let tries = 0; tries < 300; tries += 1)
    {
        const run = await me.store.getWorkflowRun(me.tenantId, runId);
        if (run !== undefined && run.status !== "running")
        {
            return run;
        }

        await new Promise((resolve) => setTimeout(resolve, 10));
    }

    throw new Error(`${runId} 가 닫히지 않았다`);
};

const APPROVE = "return await ctx.approve({ title: \"송금 3건\", detail: { 합계: 120000 } });";

beforeAll(async () =>
{
    temp = tempRoot("kernel-workflow-waits-");
    me = temp.config;
    await me.store.ensureMember(me.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });
});

afterEach(() =>
{
    installWorkflowLauncher(undefined);
    installWorkflowResumer(undefined);
});

afterAll(() =>
{
    temp.cleanup();
});

describe("워크플로의 승인 · 신호", () =>
{
    it("승인 노드는 기다림을 열고 프로젝트를 만든 사람의 받은편지함에 알리고, 그 사람이 승인하면 코드가 approved를 받는다", async () =>
    {
        const { board, runId } = await started("송금", APPROVE);
        const [wait] = await waiting(runId);

        expect(wait).toMatchObject({ index: 0, kind: "approve", name: "송금 3건", detail: { 합계: 120000 } });

        const notice = (await listInbox(me)).find((row) => row.source.type === "workflow_approval" && row.source.runId === runId);

        expect(notice).toMatchObject({
            title: "「송금 3건」 승인 요청",
            recipient: ME.userId,
            source: { type: "workflow_approval", channel: board.scope, index: 0, workflowName: "본보기" },
        });

        expect(dataOf(await call("approve", { workflow: "본보기", run: runId, approve: true }, board.channel))).toEqual({ run: runId, index: 0, title: "송금 3건", approved: true });
        expect(await settled(runId)).toMatchObject({ status: "done", result: { approved: true } });
        expect((await me.store.listWorkflowWaits(me.tenantId, runId))[0]).toMatchObject({ answer: { approved: true }, answeredBy: ME.userId, closedAt: expect.any(String) });
    });

    it("거절하면 rejected, 7일이 지나면 timeout으로 코드가 받고 이어 간다", async () =>
    {
        const rejected = await started("반려", APPROVE);

        await waiting(rejected.runId);
        await call("approve", { workflow: "본보기", run: rejected.runId, approve: false }, rejected.board.channel);

        expect(await settled(rejected.runId)).toMatchObject({ status: "done", result: { approved: false, reason: "rejected" } });

        // 실행을 붙들어 두고, 기한을 곧바로 넘기는 시계로 이 프로세스에서 돌린다
        installWorkflowLauncher(async () => undefined);
        const expired = await started("만료", `${APPROVE.replace("return ", "const 답 = ")}\nreturn { 답, 다음: "이어 감" };`);
        const record = await me.store.getWorkflowRun(me.tenantId, expired.runId);
        const run = record === undefined ? undefined : await durableRunOf(record, me);

        expect(run).toBeDefined();
        expect(run === undefined ? undefined : await executeWorkflowRun(run, me, { timer: async () => undefined })).toEqual({ kind: "done", output: { 답: { approved: false, reason: "timeout" }, 다음: "이어 감" } });
        expect((await me.store.listWorkflowWaits(me.tenantId, expired.runId))[0]).toMatchObject({ closedAt: expect.any(String) });
        expect((await me.store.listWorkflowWaits(me.tenantId, expired.runId))[0]?.answer).toBeUndefined();
    });

    it("승인은 프로젝트를 만든 사람이 직접 말한 턴에서만 하고, 다른 조직원의 턴 · 사람이 없는 턴 · 코디네이터가 그 사람 대신 맡긴 턴이면 거절한다", async () =>
    {
        const { board, coordinator, runId } = await started("결재", APPROVE);

        await waiting(runId);

        const colleague = await mentionedIn(me, board.scope, coordinator, COLLEAGUE);
        const unattended = await mentionedIn(me, board.scope, coordinator);
        // 코디네이터가 나 대신 맡긴 스레드의 턴. 나는 그 자리에서 승인한다고 말하지 않았다
        const relayed = await mentionedIn(me, board.scope, coordinator);

        await me.store.appendEvent(relayed.sessionId, {
            kind: "event",
            at: 1,
            event: { kind: "user.said", text: "승인해 줘", relay: { via: "thread.open", from: { instanceId: coordinator, name: "코디네이터" }, sessionId: board.channel.sessionId, onBehalfOf: ME } },
        }, new Date().toISOString());

        for (const caller of [colleague, unattended, relayed])
        {
            expect(messageOf(await call("approve", { workflow: "본보기", run: runId, approve: true }, caller))).toContain("프로젝트를 만든 사람이 직접 말해야");
        }

        expect(await waiting(runId)).toHaveLength(1);
        expect(dataOf(await call("approve", { workflow: "본보기", run: runId, approve: true }, board.channel))).toMatchObject({ approved: true });
        expect(await settled(runId)).toMatchObject({ status: "done" });
    });

    it("이미 답한 승인, 끝난 실행, 없는 자리에 답하면 거절하고 실행을 바꾸지 않는다", async () =>
    {
        const { board, runId } = await started("두 번", "const 하나 = await ctx.approve({ title: \"첫째\" });\nconst 둘 = await ctx.approve({ title: \"둘째\" });\nreturn { 하나, 둘 };");
        const answer = async (input: Readonly<Record<string, unknown>>): Promise<ToolOutcome> => call("approve", { workflow: "본보기", run: runId, ...input }, board.channel);

        await waiting(runId);
        await answer({ approve: true });

        const [second] = await waiting(runId);

        expect(second).toMatchObject({ index: 1, name: "둘째" });
        expect(messageOf(await answer({ index: 0, approve: false }))).toContain("이미 답을 받았거나 기한이 지났어요");
        expect(messageOf(await answer({ index: 7, approve: false }))).toContain("기다리는 승인이 없어요");
        expect(messageOf(await call("approve", { workflow: "본보기", run: "없는-실행", approve: true }, board.channel))).toContain("그 실행을 찾지 못했어요");
        expect(await waiting(runId)).toEqual([second]);

        await answer({ index: 1, approve: false });

        expect(await settled(runId)).toMatchObject({ result: { 하나: { approved: true }, 둘: { approved: false, reason: "rejected" } } });
        expect(messageOf(await answer({ index: 1, approve: true }))).toContain("이미 끝난 실행이라 답을 넣지 못했어요");
        expect((await me.store.listWorkflowWaits(me.tenantId, runId)).map((wait) => wait.answer)).toEqual([{ approved: true }, { approved: false }]);
    });

    it("신호는 그 이름으로 기다리는 자리에만 들어가고, 기다리는 자리가 없거나 승인 자리면 거절한다", async () =>
    {
        const { board, coordinator, runId } = await started("입금", "const 입금 = await ctx.waitFor(\"paid\", { timeout: \"1d\" });\nreturn 입금;");
        const signal = async (input: Readonly<Record<string, unknown>>, caller: ToolCaller = board.channel): Promise<ToolOutcome> => call("signal", { workflow: "본보기", run: runId, ...input }, caller);

        const [wait] = await waiting(runId);

        expect(wait).toMatchObject({ kind: "signal", name: "paid" });
        expect(Date.parse(wait?.deadline ?? "") - Date.parse(wait?.openedAt ?? "")).toBe(24 * 60 * 60 * 1000);
        expect(messageOf(await signal({ signal: "refunded" }))).toContain("그 이름의 신호를 기다리지 않아요");
        expect(messageOf(await call("approve", { workflow: "본보기", run: runId, approve: true }, board.channel))).toContain("기다리는 승인이 없어요");

        const approval = await started("승인만", APPROVE);

        await waiting(approval.runId);
        expect(messageOf(await call("signal", { workflow: "본보기", run: approval.runId, signal: "approve" }, approval.board.channel))).toContain("그 이름의 신호를 기다리지 않아요");

        // 신호는 사람이 없는 턴(웹훅 · 스케줄)이 넣는다
        expect(dataOf(await signal({ signal: "paid", payload: { 금액: 5000 } }, await mentionedIn(me, board.scope, coordinator)))).toEqual({ run: runId, index: 0, signal: "paid" });
        expect(await settled(runId)).toMatchObject({ result: { received: true, payload: { 금액: 5000 } } });
        expect(messageOf(await signal({ signal: "paid" }))).toContain("이미 끝난 실행이라 신호를 넣지 못했어요");

        await call("approve", { workflow: "본보기", run: approval.runId, approve: true }, approval.board.channel);
    });

    it("Workflow를 넣은 서버는 답을 훅으로 넘기고, 넣지 않은 서버는 이 프로세스에서 기다리던 노드를 깨운다", async () =>
    {
        const resumed: Array<[string, unknown]> = [];
        let misses = 1;

        installWorkflowLauncher(async () => undefined);
        installWorkflowResumer(async (token, payload) =>
        {
            // 훅이 아직 서지 않은 첫 번째는 놓치고 다시 해 본다
            if (misses > 0)
            {
                misses -= 1;

                return false;
            }

            resumed.push([token, payload]);

            return true;
        });

        const { board, runId } = await started("훅", APPROVE);
        const record = await me.store.getWorkflowRun(me.tenantId, runId);
        const run = record === undefined ? undefined : await durableRunOf(record, me);

        expect(run === undefined ? undefined : await openWorkflowWait(run, 0, { kind: "approve", title: "송금 3건", detail: null }, me)).toMatchObject({ index: 0 });
        expect(dataOf(await call("approve", { workflow: "본보기", run: runId, approve: true }, board.channel))).toMatchObject({ approved: true });
        expect(resumed).toEqual([[`workflow:${runId}:0:approve`, { approved: true }]]);
        // 이 프로세스에서 기다리는 노드는 첫 시나리오가 깨웠다(`approve` 가 답하자 실행이 닫혔다)
    });

    it("runs는 기다리는 자리(무엇을, 언제까지)를 함께 싣는다", async () =>
    {
        const { board, runId } = await started("보고", APPROVE);
        const [wait] = await waiting(runId);
        const read = dataOf(await call("runs", { workflow: "본보기", run: runId }, board.channel));

        expect(read).toMatchObject({ runs: [{ id: runId, status: "running", waiting: [{ index: 0, kind: "approve", title: "송금 3건", until: wait?.deadline }] }] });

        await call("approve", { workflow: "본보기", run: runId, approve: true }, board.channel);
        await settled(runId);

        expect((dataOf(await call("runs", { workflow: "본보기", run: runId }, board.channel)).runs as ReadonlyArray<Readonly<Record<string, unknown>>>)[0]).not.toHaveProperty("waiting");
    });
});
