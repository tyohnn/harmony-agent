import type { NewWorkflowRun, NewWorkflowVersion, Workflow, WorkflowRun, WorkflowRunEnd, WorkflowStep, WorkflowSummary, WorkflowVersion } from "./workflow-record";

/**
 * Store 포트 가운데 프로젝트의 워크플로(2026-11-26, `workflow-record.ts`). `Store` 가 이 포트를 함께 든다.
 *
 * ⚠ 누가 올리고 실행할 수 있는지, 꺼진 워크플로를 실행하지 않는 일은 커널이 정한다. DB 는 줄이 그 조직 · 그 프로젝트의 것인지와
 *    버전 · 단계 · 끝이 한 번만 적히는지를 지킨다.
 */
export interface WorkflowStore
{
    /** 그 프로젝트의 워크플로. 이름 차례이고 줄마다 마지막 실행을 싣는다 */
    listWorkflows(tenantId: string, projectId: string): Promise<ReadonlyArray<WorkflowSummary>>;
    getWorkflow(tenantId: string, id: string): Promise<Workflow | undefined>;
    /**
     * 코드 한 벌을 올린다. 그 프로젝트에 같은 이름이 없으면 새 워크플로(버전 1)를, 있으면 다음 버전을 세워 지금 버전으로 삼고 켠다.
     * 그 조직의 프로젝트가 아니면 `undefined` 다
     */
    deployWorkflow(tenantId: string, next: NewWorkflowVersion): Promise<{ readonly workflow: Workflow; readonly version: WorkflowVersion } | undefined>;
    getWorkflowVersion(tenantId: string, workflowId: string, version: number): Promise<WorkflowVersion | undefined>;
    /** 켜고 끈다. 고친 때를 적는다 */
    setWorkflowEnabled(tenantId: string, id: string, enabled: boolean, now: string): Promise<Workflow | undefined>;
    /** 실행 한 줄을 연다. 버전은 지금 버전으로 고정한다. 그 조직의 워크플로가 아니거나 꺼졌으면 `undefined` 다(켜짐을 같은 쓰기 안에서 본다) */
    startWorkflowRun(tenantId: string, run: NewWorkflowRun): Promise<WorkflowRun | undefined>;
    getWorkflowRun(tenantId: string, id: string): Promise<WorkflowRun | undefined>;
    /** 그 워크플로의 실행. 최근 것부터 `limit` 개다 */
    listWorkflowRuns(tenantId: string, workflowId: string, limit: number): Promise<ReadonlyArray<WorkflowRun>>;
    /** 단계 하나를 붙인다. 같은 자리에 이미 있거나 실행이 끝났거나 그 조직의 실행이 아니면 `false` 다 */
    appendWorkflowStep(tenantId: string, runId: string, step: WorkflowStep): Promise<boolean>;
    /** 실행의 단계. 자리 차례다 */
    listWorkflowSteps(tenantId: string, runId: string): Promise<ReadonlyArray<WorkflowStep>>;
    /** 실행을 닫는다. 이미 끝났거나 그 조직의 실행이 아니면 `undefined` 다 */
    finishWorkflowRun(tenantId: string, id: string, end: WorkflowRunEnd, now: string): Promise<WorkflowRun | undefined>;
}
