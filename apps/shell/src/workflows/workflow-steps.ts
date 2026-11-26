import type { DurableTick, WorkflowRun, WorkflowRunResult } from "@os-playground/kernel";
import type { Outcome, Step, WorkflowNode } from "@os-playground/workflows";

/**
 * 워크플로 실행(`workflow-run.ts`)의 단계. 몸통은 커널에 있고(`packages/kernel/src/workflow/durable.ts`), 여기서는 단계로 감싸기만 한다.
 *
 * ⚠ **커널은 단계의 몸 안에서만 불러온다(`await import`).** 워크플로의 패키지에는 Node 모듈이 들어가면 안 된다. 위의 import 는 타입뿐이라 삭제된다.
 * ⚠ **바로 끝나는 노드는 다시 하지 않는다(`maxRetries = 0`).** 끊긴 단계를 다시 실행하면 같은 메일 · 같은 요청이 두 번 나간다. 실패는 커널이 결과로 적어
 *    코드가 받는다. 다시 돌리기는 같은 기록이면 같은 결과라 기본대로 다시 한다.
 * ⚠ 단계와 끝을 DB 에 남기는 단계(`recordStep` · `finishStep`)는 다시 해도 같다. DB 가 같은 자리 · 이미 닫힌 실행을 다시 적지 않는다.
 */
export async function tickStep(run: WorkflowRun, journal: ReadonlyArray<Step>): Promise<DurableTick>
{
    "use step";

    const { tickWorkflowRun } = await import("@os-playground/kernel");

    return tickWorkflowRun(run, journal);
}

export async function actStep(run: WorkflowRun, node: Extract<WorkflowNode, { kind: "tool" | "agent" | "http" }>): Promise<Outcome>
{
    "use step";

    const { actWorkflowNode } = await import("@os-playground/kernel");

    return actWorkflowNode(run, node);
}

actStep.maxRetries = 0;

/** 끝난 노드 하나를 DB 의 실행 기록에 남긴다. `workflow.runs` 와 화면이 이것을 읽는다 */
export async function recordStep(run: WorkflowRun, index: number, step: Step): Promise<void>
{
    "use step";

    const { recordWorkflowStep } = await import("@os-playground/kernel");

    await recordWorkflowStep(run, index, step);
}

/** 실행을 DB 에 닫는다 */
export async function finishStep(run: WorkflowRun, end: WorkflowRunResult): Promise<void>
{
    "use step";

    const { endWorkflowRun } = await import("@os-playground/kernel");

    await endWorkflowRun(run, end);
}
