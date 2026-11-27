import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHook, sleep } from "workflow";

import { workflowToken } from "@os-playground/kernel";
import type { DurableTick, WorkflowRun } from "@os-playground/kernel";
import { LIMITS, type Json, type Step } from "@os-playground/workflows";

import { APPROVAL_WAIT_MS, RUN_CPU_MS, workflowRun } from "./workflow-run";
import { actStep, expireWaitStep, finishStep, openWaitStep, recordStep, tickStep } from "./workflow-steps";

/**
 * 워크플로 실행의 순서(`workflow-run.ts`). Workflow 의 빌드 플러그인 없이 실행하면 지시문은 아무 일도 하지 않으므로, `workflow` 와 단계를 갈음해 순서만 잰다.
 * 단계의 몸통(해석기 · 노드 실행)은 커널의 `workflow/*.test.ts` 가 잰다.
 */
const answers = new Map<string, unknown>();

vi.mock("workflow", () => ({
    createHook: vi.fn(({ token }: { token: string }) =>
        Object.assign(answers.has(token) ? Promise.resolve(answers.get(token)) : new Promise(() => undefined), { dispose: vi.fn() })),
    sleep: vi.fn(() => Promise.resolve()),
}));

vi.mock("./workflow-steps", () => ({ tickStep: vi.fn(), actStep: vi.fn(), recordStep: vi.fn(), finishStep: vi.fn(), openWaitStep: vi.fn(), expireWaitStep: vi.fn() }));

const run: WorkflowRun = { tenantId: "t1", runId: "run-1", runnerId: "user-1", source: "", input: {}, apps: ["erp"] };

const nodes = (...list: Extract<DurableTick, { kind: "nodes" }>["nodes"]): DurableTick => ({ kind: "nodes", nodes: list, cpuMs: 1 });
const done: DurableTick = { kind: "done", output: "끝", cpuMs: 1 };

/** 다시 돌리기마다 받은 기록의 길이 */
const journalLengths = (): ReadonlyArray<number> => vi.mocked(tickStep).mock.calls.map(([, journal]) => journal.length);

beforeEach(() =>
{
    answers.clear();
    vi.mocked(tickStep).mockReset();
    vi.mocked(actStep).mockReset().mockResolvedValue({ ok: true, value: null });
    vi.mocked(recordStep).mockReset().mockResolvedValue(undefined);
    vi.mocked(finishStep).mockReset().mockResolvedValue(undefined);
    vi.mocked(openWaitStep).mockReset().mockResolvedValue({ open: true });
    vi.mocked(expireWaitStep).mockReset().mockResolvedValue({});
    vi.mocked(sleep).mockClear().mockImplementation(() => Promise.resolve());
    vi.mocked(createHook).mockClear();
});

describe("워크플로 실행", () =>
{
    it("새 노드를 단계로 실행하고 그 결과를 기록에 더해 다시 돌린다", async () =>
    {
        vi.mocked(tickStep).mockResolvedValueOnce(nodes({ kind: "tool", app: "erp", tool: "close", input: {} })).mockResolvedValueOnce(done);
        vi.mocked(actStep).mockResolvedValue({ ok: true, value: 3 });

        expect(await workflowRun(run)).toEqual({ kind: "done", output: "끝" });
        expect(journalLengths()).toEqual([0, 1]);
        expect(vi.mocked(tickStep).mock.calls[1]?.[1]).toEqual([{ node: { kind: "tool", app: "erp", tool: "close", input: {} }, outcome: { ok: true, value: 3 } }]);
    });

    it("한 번에 낸 노드는 함께 실행하고 낸 차례대로 기록한다", async () =>
    {
        vi.mocked(tickStep).mockResolvedValueOnce(nodes({ kind: "tool", app: "erp", tool: "하나", input: {} }, { kind: "tool", app: "erp", tool: "둘", input: {} })).mockResolvedValueOnce(done);
        vi.mocked(actStep).mockImplementation(async (_, node) => ({ ok: true, value: node.kind === "tool" ? node.tool : null }));

        await workflowRun(run);

        const journal: ReadonlyArray<Step> = vi.mocked(tickStep).mock.calls[1]?.[1] ?? [];
        expect(journal.map((step) => step.outcome)).toEqual([{ ok: true, value: "하나" }, { ok: true, value: "둘" }]);
    });

    it("노드가 끝나면 기록과 같은 자리로 DB 에 남기고, 끝을 돌려주기 전에 실행을 DB 에 닫는다", async () =>
    {
        vi.mocked(tickStep)
            .mockResolvedValueOnce(nodes({ kind: "http", method: "GET", url: "https://a.example.com", headers: {}, body: null }, { kind: "http", method: "GET", url: "https://b.example.com", headers: {}, body: null }))
            .mockResolvedValueOnce(nodes({ kind: "tool", app: "erp", tool: "close", input: {} }))
            .mockResolvedValueOnce(done);

        expect(await workflowRun(run)).toEqual({ kind: "done", output: "끝" });
        expect(vi.mocked(recordStep).mock.calls.map(([, index, step]) => [index, step.node.kind])).toEqual([[0, "http"], [1, "http"], [2, "tool"]]);
        expect(finishStep).toHaveBeenCalledWith(run, { kind: "done", output: "끝" });
    });

    it("승인 노드는 그 자리의 훅으로 답을 기다리고, 7일 안에 답이 없으면 timeout 으로 넘긴다", async () =>
    {
        vi.mocked(tickStep).mockResolvedValueOnce(nodes({ kind: "approve", title: "보낼까요", detail: null })).mockResolvedValueOnce(done);
        answers.set(workflowToken("run-1", 0, "approve"), { approved: true });

        await workflowRun(run);
        expect(vi.mocked(tickStep).mock.calls[1]?.[1][0]?.outcome).toEqual({ ok: true, value: { approved: true } });

        vi.mocked(tickStep).mockReset().mockResolvedValueOnce(nodes({ kind: "approve", title: "보낼까요", detail: null })).mockResolvedValueOnce(done);
        answers.clear();

        await workflowRun(run);
        expect(vi.mocked(tickStep).mock.calls[1]?.[1][0]?.outcome).toEqual({ ok: true, value: { approved: false, reason: "timeout" } });
        expect(sleep).toHaveBeenCalledWith(7 * 24 * 60 * 60 * 1000);
        expect(expireWaitStep).toHaveBeenCalledWith(run, 0);
    });

    it("기다림은 훅을 만든 뒤 DB 에 열고, 이미 닫힌 자리면 기다리지 않고 그 답을 받는다", async () =>
    {
        vi.mocked(tickStep).mockResolvedValueOnce(nodes({ kind: "approve", title: "보낼까요", detail: null })).mockResolvedValueOnce(done);
        vi.mocked(openWaitStep).mockImplementation(async () =>
        {
            expect(createHook).toHaveBeenCalledWith({ token: workflowToken("run-1", 0, "approve") });

            return { open: false, answer: { approved: true } };
        });

        await workflowRun(run);

        expect(openWaitStep).toHaveBeenCalledWith(run, 0, { kind: "approve", title: "보낼까요", detail: null });
        expect(vi.mocked(tickStep).mock.calls[1]?.[1][0]?.outcome).toEqual({ ok: true, value: { approved: true } });
        expect(sleep).not.toHaveBeenCalled();
    });

    it("기한에 닫으려 할 때 DB 에 답이 먼저 닫혀 있으면(훅으로 넘기지 못한 답) 그 답을 받는다", async () =>
    {
        vi.mocked(tickStep).mockResolvedValueOnce(nodes({ kind: "wait", signal: "paid", timeoutMs: 1000 })).mockResolvedValueOnce(done);
        vi.mocked(expireWaitStep).mockResolvedValue({ answer: { amount: 3 } });

        await workflowRun(run);

        expect(vi.mocked(tickStep).mock.calls[1]?.[1][0]?.outcome).toEqual({ ok: true, value: { received: true, payload: { amount: 3 } } });
    });

    it("승인은 approved 가 true 인 답만 승인으로 보고, 신호의 토큰으로는 승인 자리를 깨우지 못한다", async () =>
    {
        const approve = (): void =>
        {
            vi.mocked(tickStep).mockReset().mockResolvedValueOnce(nodes({ kind: "approve", title: "보낼까요", detail: null })).mockResolvedValueOnce(done);
        };

        approve();
        answers.set(workflowToken("run-1", 0, "approve"), { approved: "yes" });
        await workflowRun(run);
        expect(vi.mocked(tickStep).mock.calls[1]?.[1][0]?.outcome).toEqual({ ok: true, value: { approved: false, reason: "rejected" } });

        approve();
        answers.clear();
        answers.set(workflowToken("run-1", 0, "signal:approve"), { approved: true });
        await workflowRun(run);
        expect(vi.mocked(tickStep).mock.calls[1]?.[1][0]?.outcome).toEqual({ ok: true, value: { approved: false, reason: "timeout" } });
    });

    it("잠들기는 Workflow 의 sleep 으로 기다리고, 정한 시각까지 멈추기는 그 시각을 넘긴다", async () =>
    {
        vi.mocked(tickStep).mockResolvedValueOnce(nodes({ kind: "sleep", ms: 3_600_000 }, { kind: "sleep_until", at: "2026-12-01T09:00:00+09:00" })).mockResolvedValueOnce(done);

        await workflowRun(run);

        expect(vi.mocked(sleep).mock.calls).toEqual([[3_600_000], [new Date("2026-12-01T09:00:00+09:00")]]);
        expect(actStep).not.toHaveBeenCalled();
    });

    it("신호를 받으면 그 값으로, 시간이 다 되면 받지 못했다고 코드에 넘긴다", async () =>
    {
        vi.mocked(tickStep)
            .mockResolvedValueOnce(nodes({ kind: "wait", signal: "paid", timeoutMs: 1000 }))
            .mockResolvedValueOnce(nodes({ kind: "wait", signal: "paid", timeoutMs: 1000 }))
            .mockResolvedValueOnce(done);
        answers.set(workflowToken("run-1", 0, "signal:paid"), { amount: 3 });

        await workflowRun(run);

        const journal: ReadonlyArray<Step> = vi.mocked(tickStep).mock.calls[2]?.[1] ?? [];
        expect(journal.map((step) => step.outcome)).toEqual([{ ok: true, value: { received: true, payload: { amount: 3 } } }, { ok: true, value: { received: false } }]);
    });

    it("에이전트 노드는 단계로 실행하지 않고 그 자리의 훅으로 턴의 결과를 기다리며, 1시간 안에 오지 않으면 timeout 으로 넘긴다", async () =>
    {
        const agent = { kind: "agent", agent: "리서처", input: { 주제: "경쟁사" } } as const;
        vi.mocked(tickStep).mockResolvedValueOnce(nodes(agent)).mockResolvedValueOnce(done);
        answers.set(workflowToken("run-1", 0, "agent"), { ok: true, value: { text: "세 곳이에요", thread: "m-1" } });

        await workflowRun(run);

        expect(openWaitStep).toHaveBeenCalledWith(run, 0, agent);
        expect(actStep).not.toHaveBeenCalled();
        expect(vi.mocked(tickStep).mock.calls[1]?.[1][0]?.outcome).toEqual({ ok: true, value: { text: "세 곳이에요", thread: "m-1" } });

        vi.mocked(tickStep).mockReset().mockResolvedValueOnce(nodes(agent)).mockResolvedValueOnce(done);
        answers.clear();

        await workflowRun(run);

        expect(sleep).toHaveBeenCalledWith(60 * 60 * 1000);
        expect(vi.mocked(tickStep).mock.calls[1]?.[1][0]?.outcome).toMatchObject({ ok: false, error: { code: "timeout" } });
    });

    it("에이전트에게 맡기지 못해 이미 닫힌 자리면 기다리지 않고 그 실패를 코드에 넘긴다", async () =>
    {
        vi.mocked(tickStep).mockResolvedValueOnce(nodes({ kind: "agent", agent: "없는 이", input: null })).mockResolvedValueOnce(done);
        vi.mocked(openWaitStep).mockResolvedValue({ open: false, answer: { ok: false, error: { code: "agent_missing", message: "없어요" } } });

        await workflowRun(run);

        expect(sleep).not.toHaveBeenCalled();
        expect(vi.mocked(tickStep).mock.calls[1]?.[1][0]?.outcome).toEqual({ ok: false, error: { code: "agent_missing", message: "없어요" } });
    });

    it("해석기가 실행을 실패로 닫으면 그 오류로 끝난다", async () =>
    {
        vi.mocked(tickStep).mockResolvedValueOnce({ kind: "failed", error: { code: "diverged", message: "다른 노드" }, cpuMs: 1 });

        expect(await workflowRun(run)).toEqual({ kind: "failed", error: { code: "diverged", message: "다른 노드" } });
    });

    it("승인을 기다리는 시간과 다시 돌리기 시간의 한도는 도메인의 한도와 같다", () =>
    {
        expect(APPROVAL_WAIT_MS).toBe(LIMITS.waitMs);
        expect(RUN_CPU_MS).toBe(LIMITS.runCpuMs);
    });

    it("다시 돌리기에 쓴 해석기 시간의 합이 60초를 넘으면 실행을 닫는다", async () =>
    {
        vi.mocked(tickStep).mockResolvedValue({ kind: "nodes", nodes: [{ kind: "sleep", ms: 1000 }], cpuMs: RUN_CPU_MS / 2 + 1 });

        expect(await workflowRun(run)).toMatchObject({ kind: "failed", error: { code: "cpu" } });
        expect(tickStep).toHaveBeenCalledTimes(2);
    });
});
