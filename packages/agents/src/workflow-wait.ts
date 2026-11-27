import type { Json } from "@os-playground/workflows";

/**
 * 워크플로 실행이 기다리는 자리(2026-11-26): 승인(`ctx.approve`) · 신호(`ctx.waitFor`) · 에이전트에게 맡긴 일(`ctx.agent`, 2026-11-27). 실행의 자리(`index`)마다 한 줄이다.
 *
 * - 기다림은 노드가 기다리기 시작할 때 열리고, 답이 오거나 기한이 지나면 닫힌다. 닫힌 기다림은 다시 열리지도 다시 답하지도 않는다.
 * - 답(`answer`)은 승인이면 `{ approved }`, 신호면 그 값, 에이전트면 코드가 받을 결과(`{ ok, value }` 나 `{ ok: false, error }`)다. 기한이 지나 닫으면 답 없이 닫힌 때만 적는다(`expired`).
 * - 누가 답할 수 있는지는 커널이 정한다. DB 는 그 조직 · 그 실행의 자리인지와, 한 번만 열리고 한 번만 닫히는지를 지킨다.
 *
 * ⚠ DB 의 짝: `supabase/migrations/20261127000000_workflow_agent_waits.sql` 의 `workflow_wait.kind` 검사. 한쪽을 고치면 다른 쪽도 함께 고친다.
 */
export const WORKFLOW_WAIT_KINDS = ["approve", "signal", "agent"] as const;

export type WorkflowWaitKind = typeof WORKFLOW_WAIT_KINDS[number];

export interface WorkflowWait
{
    readonly runId: string;
    readonly tenantId: string;
    readonly index: number;
    readonly kind: WorkflowWaitKind;
    /** 승인이면 사람에게 보이는 제목, 신호면 신호 이름, 에이전트면 맡은 에이전트의 이름 */
    readonly name: string;
    /** 승인의 자세한 글이나 에이전트에게 넘긴 입력. 코드가 넘긴 값 그대로다 */
    readonly detail?: Json;
    readonly openedAt: string;
    /** 이때까지 답이 없으면 닫는다 */
    readonly deadline: string;
    /** 닫힌 때. 열려 있으면 없다 */
    readonly closedAt?: string;
    /** 답한 사람. 기한이 지나 닫혔거나 사람이 아닌 쪽(신호)이 답했으면 없다 */
    readonly answeredBy?: string;
    /** 받은 답. 기한이 지나 닫혔으면 없다 */
    readonly answer?: Json;
}

export interface NewWorkflowWait
{
    readonly index: number;
    readonly kind: WorkflowWaitKind;
    readonly name: string;
    readonly detail?: Json;
    readonly now: string;
    readonly deadline: string;
}

/** 기다림을 닫는 값. `answer` 가 없으면 기한이 지나 닫는 것이다 */
export interface WorkflowWaitClose
{
    readonly answer?: Json;
    readonly answeredBy?: string;
    readonly now: string;
}

/** 열려 있는가 */
export const waitOpen = (wait: Pick<WorkflowWait, "closedAt">): boolean => wait.closedAt === undefined;

/** 기한이 지나 답 없이 닫혔는가 */
export const waitExpired = (wait: Pick<WorkflowWait, "closedAt" | "answer">): boolean => wait.closedAt !== undefined && wait.answer === undefined;
