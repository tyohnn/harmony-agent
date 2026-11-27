import type { NewWorkflowAppSubscription, WorkflowAppSubscription } from "./workflow-record";

/**
 * Store 포트 가운데 워크플로의 앱 이벤트 구독(2026-11-27). 코드의 `appEvent()` 마다 앱에 신청한 MCP Events 구독과 그 서명 비밀을 둔다. `Store` 가 이 포트를 함께 든다.
 *
 * ⚠ 무엇을 구독할지와 앱에 언제 신청하고 뗄지는 커널이 정한다. DB 는 줄이 그 조직의 워크플로의 것인지와 (워크플로, 앱, 이벤트)마다 하나인지를 지킨다.
 * ⚠ 비밀은 줄과 함께 읽는 길(`getWorkflowAppSubscription` · `openWorkflowAppSubscription`)로만 나간다. 목록에는 싣지 않는다.
 */
export interface WorkflowAppEventStore
{
    /** 그 워크플로의 구독. 앱 · 이벤트 차례다. 다른 조직의 워크플로면 빈 목록이다 */
    listWorkflowAppSubscriptions(tenantId: string, workflowId: string): Promise<ReadonlyArray<WorkflowAppSubscription>>;
    /** 구독 하나와 그 비밀. 다른 조직의 줄이면 `undefined` 다 */
    getWorkflowAppSubscription(tenantId: string, id: string): Promise<{ readonly subscription: WorkflowAppSubscription; readonly secret: string } | undefined>;
    /**
     * 구독을 `pending` 으로 둔다. 같은 (워크플로, 앱, 이벤트)가 이미 있으면 새로 두지 않고 처음 줄과 비밀을 돌려준다. 동시에 불러도 줄은 하나다.
     * 그 조직의 워크플로가 아니면 `undefined` 다
     */
    openWorkflowAppSubscription(tenantId: string, subscription: NewWorkflowAppSubscription): Promise<{ readonly subscription: WorkflowAppSubscription; readonly secret: string } | undefined>;
    /** 앱이 받아 준 구독을 `active` 로 적는다. 없는 줄이면 `undefined` 다 */
    activateWorkflowAppSubscription(tenantId: string, id: string, now: string): Promise<WorkflowAppSubscription | undefined>;
    /** 구독을 지운다. 지웠으면 `true` 다 */
    dropWorkflowAppSubscription(tenantId: string, id: string): Promise<boolean>;
}
