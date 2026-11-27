import type { NewWorkflowWait, WorkflowWait, WorkflowWaitClose } from "./workflow-wait";

/**
 * Store 포트 가운데 워크플로 실행이 기다리는 자리(2026-11-26, `workflow-wait.ts`). `Store` 가 이 포트를 함께 든다.
 *
 * ⚠ 누가 답하는지는 커널이 정한다. DB 는 그 조직 · 그 실행의 자리인지와, 기다림이 자리마다 한 번만 열리고 한 번만 닫히는지를 지킨다.
 */
export interface WorkflowWaitStore
{
    /**
     * 기다림을 연다. 같은 자리에 이미 있으면 새로 열지 않고 있던 줄을 `created: false` 로 돌려준다(Workflow 가 단계를 다시 해도 한 번만 선다).
     * 끝난 실행이거나 그 조직의 실행이 아니면 `undefined` 다
     */
    openWorkflowWait(tenantId: string, runId: string, wait: NewWorkflowWait): Promise<{ readonly wait: WorkflowWait; readonly created: boolean } | undefined>;
    /** 실행의 기다림. 자리 차례다 */
    listWorkflowWaits(tenantId: string, runId: string): Promise<ReadonlyArray<WorkflowWait>>;
    /**
     * 열린 기다림 하나를 닫는다. 이미 닫혔거나, 실행이 끝났거나, 없는 자리면 `undefined` 다.
     * ⚠ 밖에서 넣은 배달 번호(`answeredBy` 가 `webhook:` 로 시작)는 한 실행에서 한 자리만 닫는다. 같은 번호로 다른 자리를 닫으려 하면 `undefined` 다
     */
    closeWorkflowWait(tenantId: string, runId: string, index: number, close: WorkflowWaitClose): Promise<WorkflowWait | undefined>;
}
