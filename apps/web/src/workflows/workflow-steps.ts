import type { DurableTick, WorkflowRun, WorkflowRunResult } from "@os-playground/kernel";
import type { Json, Outcome, Step, WorkflowNode } from "@os-playground/workflows";

/**
 * 워크플로 실행(`workflow-run.ts`)의 단계. 몸통은 커널에 있고(`packages/kernel/src/workflow/durable.ts`), 여기서는 단계로 감싸기만 한다.
 *
 * ⚠ **커널은 단계의 몸 안에서만 불러온다(`await import`).** 워크플로의 패키지에는 Node 모듈이 들어가면 안 된다. 위의 import 는 타입뿐이라 삭제된다.
 * ⚠ **바로 끝나는 노드는 다시 하지 않는다(`maxRetries = 0`).** 끊긴 단계를 다시 실행하면 같은 메일 · 같은 요청이 두 번 나간다. 실패는 커널이 결과로 적어
 *    코드가 받는다. 다시 돌리기는 같은 기록이면 같은 결과라 기본대로 다시 한다.
 * ⚠ 단계와 끝을 DB 에 남기는 단계(`recordStep` · `finishStep`)는 다시 해도 같다. DB 가 같은 자리 · 이미 닫힌 실행을 다시 적지 않는다.
 *    기다림을 여닫는 단계(`openWaitStep` · `expireWaitStep`)도 같다. 같은 자리는 한 번만 열리고 한 번만 닫힌다.
 */
export async function tickStep(run: WorkflowRun, journal: ReadonlyArray<Step>): Promise<DurableTick>
{
    "use step";

    const { tickWorkflowRun } = await import("@os-playground/kernel");

    return tickWorkflowRun(run, journal);
}

export async function actStep(run: WorkflowRun, node: Extract<WorkflowNode, { kind: "tool" | "http" }>): Promise<Outcome>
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

/** 기다림의 지금. 열려 있으면 `open`, 이미 닫혔으면 받은 답(기한으로 닫혔으면 없다)이다 */
export type WaitState = { readonly open: true } | { readonly open: false; readonly answer?: Json };

/**
 * 승인 · 신호 · 에이전트의 기다림을 DB 에 연다. 처음 열 때 승인이면 프로젝트를 만든 사람에게 알리고, 에이전트면 그 에이전트의 스레드를 열어 일을 맡긴다.
 * 끝난 실행이면 닫힌 것으로 돌려준다. 에이전트에게 맡기지 못했으면 그 실패로 이미 닫힌 것을 돌려준다.
 * ⚠ 훅을 만든 뒤에 연다. 기다림이 DB 에 서야 답이 들어오고, 그 답은 이미 선 훅으로 간다
 * ⚠ 다시 해도 같다. 같은 자리는 한 번만 열리고, 스레드는 처음 열릴 때만 연다
 */
export async function openWaitStep(run: WorkflowRun, index: number, node: Extract<WorkflowNode, { kind: "approve" | "wait" | "agent" }>): Promise<WaitState>
{
    "use step";

    const { openAgentWait, openWorkflowWait } = await import("@os-playground/kernel");
    const wait = node.kind === "agent" ? await openAgentWait(run, index, node) : await openWorkflowWait(run, index, node);

    if (wait === undefined)
    {
        return { open: false };
    }

    return wait.closedAt === undefined ? { open: true } : { open: false, ...(wait.answer === undefined ? {} : { answer: wait.answer }) };
}

/** 기한이 지나 기다림을 닫는다. 그 사이 답이 먼저 닫았으면 그 답을 돌려준다(훅으로 넘기지 못한 답) */
export async function expireWaitStep(run: WorkflowRun, index: number): Promise<{ readonly answer?: Json }>
{
    "use step";

    const { expireWorkflowWait } = await import("@os-playground/kernel");
    const answer = await expireWorkflowWait(run, index);

    return answer === undefined ? {} : { answer };
}
