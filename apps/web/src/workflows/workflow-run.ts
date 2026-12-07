import { createHook, sleep } from "workflow";

import type { WorkflowRun, WorkflowRunError } from "@os-playground/kernel";
import type { Json, Outcome, Step, WorkflowNode } from "@os-playground/workflows";
// ⚠ 몸에는 의존 없는 두 파일(결과 읽기 · 한도)만 들인다. 패키지 입구는 effect 를 끌고 온다
import { agentOutcome } from "@os-playground/workflows/agent";
import { LIMITS } from "@os-playground/workflows/limits";

import { actStep, expireWaitStep, finishStep, openWaitStep, recordStep, tickStep } from "./workflow-steps";

/**
 * 코드로 짠 워크플로의 실행 하나(2026-11-26). 에이전트의 턴과 별개로, 올린 코드를 격리된 해석기로 다시 돌리며 노드마다 Workflow SDK 의 단계로 잇는다.
 *
 * - 바로 끝나는 노드(앱 · HTTP)는 단계 하나(`actStep`)다. 한 번에 낸 노드들은 함께 실행하고 낸 차례대로 기록한다.
 * - 잠들기는 Workflow 의 `sleep`, 승인 · 신호 · 에이전트는 훅(`createHook`)과 기한 `sleep` 의 경주다. 서버가 내려가도 기다림은 이어진다.
 *   훅을 만든 뒤 DB 에 기다림을 열고(`openWaitStep`, 승인이면 받은편지함에 알리고 에이전트면 스레드를 열어 맡긴다), 기한이 먼저 오면 DB 에서 닫는다(`expireWaitStep`).
 *   에이전트의 답은 커널이 그 턴이 끝날 때 넘기는 결과(`{ ok, value }` 나 `{ ok: false, error }`)다.
 *   답은 커널이 DB 의 기다림을 닫은 뒤 훅으로 넘긴다. 훅으로 넘기지 못한 답은 기한에 DB 에서 받는다.
 *
 * ⚠ **기록은 이 몸이 들고 있다.** 단계의 결과는 Workflow 가 남기므로 다시 시작하면 같은 기록이 다시 선다. 다시 돌리기(`tickStep`)는 그 기록을 받는다.
 *    DB 의 단계 줄(`recordStep`)과 끝(`finishStep`)은 사람과 도구가 읽는 거울이다. 기록에 더한 차례대로 남기고, 끝은 돌려주기 전에 남긴다.
 * ⚠ **워크플로의 몸에는 Node 모듈을 들이지 않는다.** 커널은 타입만 가져오고, 도메인은 의존 없는 결과 읽기 · 한도만 들인다. 해석기와 실행은 단계 안에서 커널을 불러 한다.
 * ⚠ 다시 돌리기에 쓴 해석기 시간을 모아 60초를 넘으면 닫는다(커널의 `LIMITS.runCpuMs` 와 같은 값). 단계 수의 상한은 해석기가 지킨다.
 */
export type RunEnd = { readonly kind: "done"; readonly output: Json } | { readonly kind: "failed"; readonly error: WorkflowRunError };

export const RUN_CPU_MS = 60_000;

/**
 * 승인 · 신호를 기다리는 가장 긴 시간. 승인은 늘 7일이고 신호는 노드가 정한 시간이다.
 * ⚠ 도메인의 `LIMITS.waitMs` 와 같은 값이다. 몸에 도메인 패키지를 들이지 않으려고 따로 적고, 시험이 둘을 견준다(DB 의 기한과 실제로 닫히는 때가 같아야 한다)
 */
export const APPROVAL_WAIT_MS = 7 * 24 * 60 * 60 * 1000;

const ok = (value: Json): Outcome => ({ ok: true, value });

/** 훅의 토큰. 커널의 `workflowToken` 과 같은 모양이고 시험이 둘을 견준다. 종류를 실어 승인 자리에 신호를 넣지 못하게 한다 */
const token = (run: WorkflowRun, index: number, kind: string): string => `workflow:${run.runId}:${index}:${kind}`;

type Waiting = Extract<WorkflowNode, { kind: "approve" | "wait" | "agent" }>;

const kindOf = (node: Waiting): string => (node.kind === "wait" ? `signal:${node.signal}` : node.kind);

const waitFor = async (run: WorkflowRun, index: number, node: Waiting, ms: number): Promise<Json | undefined> =>
{
    const hook = createHook<Json>({ token: token(run, index, kindOf(node)) });

    try
    {
        const state = await openWaitStep(run, index, node);
        if (!state.open)
        {
            return state.answer;
        }

        const answer = await Promise.race([hook, sleep(ms).then(() => undefined)]);

        return answer === undefined ? (await expireWaitStep(run, index)).answer : answer;
    }
    finally
    {
        hook.dispose();
    }
};

const isAnswer = (value: Json | undefined): value is { readonly [key: string]: Json } => typeof value === "object" && value !== null && !Array.isArray(value);

/** 노드 하나를 실행하거나 기다린다. `index` 는 기록에서 이 노드의 자리이고 훅의 토큰에 실린다 */
const perform = async (run: WorkflowRun, node: WorkflowNode, index: number): Promise<Outcome> =>
{
    switch (node.kind)
    {
        case "tool":
        case "http":
            return actStep(run, node);
        case "agent":
            return agentOutcome(await waitFor(run, index, node, LIMITS.agentMs));
        case "approve":
        {
            const answer = await waitFor(run, index, node, APPROVAL_WAIT_MS);

            return ok(answer === undefined ? { approved: false, reason: "timeout" } : isAnswer(answer) && answer.approved === true ? { approved: true } : { approved: false, reason: "rejected" });
        }
        case "sleep":
            await sleep(node.ms);

            return ok(null);
        case "sleep_until":
            await sleep(new Date(node.at));

            return ok(null);
        case "wait":
        {
            const payload = await waitFor(run, index, node, node.timeoutMs);

            return ok(payload === undefined ? { received: false } : { received: true, payload });
        }
    }
};

/** 다시 돌리며 노드를 실행하고 끝을 돌려준다. DB 의 단계 줄도 여기서 남긴다 */
const drive = async (run: WorkflowRun): Promise<RunEnd> =>
{
    const journal: Array<Step> = [];
    let spent = 0;

    for (;;)
    {
        if (spent > RUN_CPU_MS)
        {
            return { kind: "failed", error: { code: "cpu", message: `다시 돌리기에 쓴 시간이 ${RUN_CPU_MS / 1000}초를 넘었어요. 단계를 줄이거나 일을 나눠 다른 실행으로 넘겨 주세요` } };
        }

        const result = await tickStep(run, [...journal]);
        spent += result.cpuMs;
        if (result.kind !== "nodes")
        {
            return result.kind === "done" ? { kind: "done", output: result.output } : { kind: "failed", error: result.error };
        }

        const start = journal.length;
        const outcomes = await Promise.all(result.nodes.map((node, offset) => perform(run, node, start + offset)));
        for (const [offset, node] of result.nodes.entries())
        {
            const outcome = outcomes[offset];
            if (outcome !== undefined)
            {
                await recordStep(run, journal.length, { node, outcome });
                journal.push({ node, outcome });
            }
        }
    }
};

export async function workflowRun(run: WorkflowRun): Promise<RunEnd>
{
    "use workflow";

    const end = await drive(run);
    await finishStep(run, end);

    return end;
}
