import type { DurableTurn, ParkedAsk, PendingAnswers, SliceInput, SliceOutcome } from "@os-playground/kernel";

/**
 * 턴 워크플로(`session-turn.ts`)의 단계. 몸통은 모두 커널에 있고(`packages/kernel/src/durable.ts`), 여기서는 단계로 감싸기만 한다.
 *
 * ⚠ **커널은 단계의 몸 안에서만 불러온다(`await import`).** 워크플로의 패키지에는 Node 모듈이 들어가면 안 된다. 위의 import 는 타입뿐이라 삭제된다.
 * ⚠ **조각과 정리는 다시 하지 않는다(`maxRetries = 0`).** 끊긴 조각을 처음부터 다시 실행하면 이미 실행된 도구를 다시 실행한다. 정리는 대기열의 다음 메시지로
 *    `user.said` 를 내므로, 낸 뒤에 다시 하면 그 말을 꺼낸 것으로 읽어 연 턴을 건너뛴다. 조각의 실패는 워크플로가 받아 턴을 실패로 닫는다.
 *    실패로 닫기와 답 나누기는 DB 에 한 번만 남거나 읽기만 하므로 기본대로 다시 한다.
 */
export async function sliceStep(input: SliceInput): Promise<SliceOutcome>
{
    "use step";

    const { runSlice } = await import("@os-playground/kernel");

    return runSlice(input);
}

sliceStep.maxRetries = 0;

export async function pendingStep(turn: DurableTurn, parked: ReadonlyArray<ParkedAsk>): Promise<PendingAnswers>
{
    "use step";

    const { pendingAnswers } = await import("@os-playground/kernel");

    return pendingAnswers(turn, parked);
}

export async function settleStep(turn: DurableTurn): Promise<DurableTurn | undefined>
{
    "use step";

    const { settleTurn } = await import("@os-playground/kernel");

    return settleTurn(turn);
}

settleStep.maxRetries = 0;

export async function failStep(turn: DurableTurn, message: string): Promise<void>
{
    "use step";

    const { failTurn } = await import("@os-playground/kernel");

    await failTurn(turn, message);
}
