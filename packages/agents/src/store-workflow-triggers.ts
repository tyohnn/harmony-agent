import type { NewTriggeredRun, ScheduledWorkflow, TriggeredRunStart } from "./workflow-record";

/**
 * Store 포트 가운데 워크플로의 트리거(2026-11-27): 일정이 걸린 워크플로를 찾고 웹훅의 비밀을 둔다. `Store` 가 이 포트를 함께 든다.
 *
 * ⚠ 언제 실행할지, 서명이 맞는지, 누가 비밀을 볼 수 있는지는 커널이 정한다. DB 는 줄이 그 조직의 것인지와 비밀이 워크플로마다 하나인지를 지킨다.
 * ⚠ 같은 때 · 같은 웹훅이 두 번 와도 실행이 한 번만 열리고, 도는 실행이 상한을 넘지 않는 일은 한 쓰기(`startTriggeredWorkflowRun`) 안에서 지킨다.
 */
export interface WorkflowTriggerStore
{
    /** 그 조직의 켜진 워크플로 가운데 지금 버전에 schedule 이 있는 것. 꺼진 워크플로 · 지난 버전의 일정은 싣지 않는다. 번호 차례다 */
    listScheduledWorkflows(tenantId: string): Promise<ReadonlyArray<ScheduledWorkflow>>;
    /**
     * 트리거가 실행을 연다. 버전은 지금 버전으로 고정한다. 같은 워크플로에 같은 트리거 번호의 실행이 있으면 `duplicate`, 도는 실행이 `maxRunning` 개면 `busy`,
     * 꺼졌으면 `disabled`, 그 조직의 워크플로가 아니면 `missing` 이다. 동시에 와도 이 판정과 열기가 한 쓰기 안에서 일어난다
     */
    startTriggeredWorkflowRun(tenantId: string, run: NewTriggeredRun): Promise<TriggeredRunStart>;
    /** 그 워크플로의 웹훅 비밀. 아직 만들지 않았으면 `undefined` 다 */
    getWorkflowHookSecret(tenantId: string, workflowId: string): Promise<string | undefined>;
    /** 비밀이 없을 때만 `candidate` 를 두고, 있든 새로 두었든 정해진 비밀을 돌려준다. 동시에 불러도 비밀은 하나다. 그 조직의 워크플로가 아니면 `undefined` 다 */
    ensureWorkflowHookSecret(tenantId: string, workflowId: string, candidate: string, now: string): Promise<string | undefined>;
    /** 웹훅 비밀을 바꾼다(없으면 둔다). 그 조직의 워크플로가 아니면 `false` 다 */
    setWorkflowHookSecret(tenantId: string, workflowId: string, secret: string, now: string): Promise<boolean>;
}
