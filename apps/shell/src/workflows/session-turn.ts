import { createHook, sleep } from "workflow";

import type { DurableTurn, ParkedAsk, SliceInput, SliceOutcome } from "@os-playground/kernel";
import type { Decision } from "@os-playground/session";

import { failStep, pendingStep, settleStep, sliceStep } from "./steps";

/**
 * 세션의 차례 워크플로(2026-11-07, `docs/decisions/2026-11-06-에이전트의-차례는-Workflow-SDK-의-단계로-나눠-돌리고-durable-harness-는-쓰지-않는다.md`).
 * 커널이 실물 차례를 열 때 `start(sessionTurn, [turn])` 으로 연다(`instrumentation.ts` 가 넣은 포트). 차례가 끝나면 대기열의 다음 말로 이어 간다.
 *
 * ⚠ **워크플로의 몸에는 Node 모듈을 들이지 않는다.** 시계는 `sleep`, 기다림은 `createHook` 이고, 장부는 단계(`steps.ts`)만 읽는다.
 * ⚠ **맡겨 둔 물음은 훅을 모두 먼저 세운 뒤 기다린다.** 하나씩 세우면 뒤의 물음에 먼저 온 답이 훅을 찾지 못한다. 기다림의 상한은 7일이고, 넘으면 거절로 본다.
 * ⚠ 조각은 `MAX_SLICES` 까지만 잇는다. 넘거나 조각이 실패하면 차례를 실패로 닫고 대기열로 넘어간다.
 */
export const MAX_SLICES = 12;

const APPROVAL_WAIT = "7d";

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const waitAnswers = async (turn: DurableTurn, parked: ReadonlyArray<ParkedAsk>): Promise<Record<string, Decision>> =>
{
    const pending = await pendingStep(turn, parked);
    const answers: Record<string, Decision> = { ...pending.answered };
    const hooks = pending.waiting.map((waiting) => ({ requestId: waiting.requestId, hook: createHook<Decision>({ token: waiting.token }) }));
    // ⚠ 훅은 워크플로가 멈출 때 선다. 다음 단계에서 장부를 다시 읽으면, 첫 읽기와 훅이 서기 사이에 적힌 답도 잃지 않는다
    const recheck = hooks.length === 0 ? pending : await pendingStep(turn, parked);
    const expired = sleep(APPROVAL_WAIT).then((): Decision => "deny");

    for (const { requestId, hook } of hooks)
    {
        answers[requestId] = recheck.answered[requestId] ?? await Promise.race([hook, expired]);
        hook.dispose();
    }

    return answers;
};

const runSlices = async (turn: DurableTurn): Promise<void> =>
{
    let previous: Extract<SliceOutcome, { kind: "sliced" }> | undefined;
    let answers: Record<string, Decision> | undefined;

    for (let slice = 0; slice < MAX_SLICES; slice += 1)
    {
        const input: SliceInput = { ...turn, slice, ...(previous === undefined ? {} : { previous }), ...(answers === undefined ? {} : { answers }) };
        let outcome: SliceOutcome;

        try
        {
            outcome = await sliceStep(input);
        }
        catch (error)
        {
            await failStep(turn, `차례를 이어 가지 못했어요: ${messageOf(error)}`);

            return;
        }

        if (outcome.kind === "finished")
        {
            return;
        }

        answers = outcome.parked.length === 0 ? undefined : await waitAnswers(turn, outcome.parked);
        previous = outcome;
    }

    await failStep(turn, `차례가 너무 길어 ${MAX_SLICES}번째 조각에서 멈췄어요. 이어서 말해 주세요.`);
};

export async function sessionTurn(first: DurableTurn): Promise<void>
{
    "use workflow";

    for (let turn: DurableTurn | undefined = first; turn !== undefined; turn = await settleStep(turn))
    {
        await runSlices(turn);
    }
}
