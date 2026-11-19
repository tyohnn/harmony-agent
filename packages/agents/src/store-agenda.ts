import type { ChannelScope } from "./channel";
import type { NewPlanItem, PlanItem, PlanPatch } from "./plan";
import type { NewSessionWake, SessionWake, SessionWakeStatus } from "./session-wake";

/**
 * Store 포트 가운데 채널의 계획(`plan_item`)과 세션을 잇는 예약(`session_wake`, 2026-11-06). `Store` 가 이 포트를 함께 든다.
 *
 * ⚠ 계획은 채널이 그 테넌트의 팀 · 프로젝트인지와 고친 이가 그 조직의 사람 · 배포된 에이전트인지, 맡은 이가 그 조직의 배포된 에이전트인지만 지킨다. 누가 고칠 수 있는지는
 *    커널(코디네이터 판정)이 정한다.
 * ⚠ 예약은 세션이 그 테넌트의 것인지만 지킨다. 실행하는 쪽이 둘이어도 한 번만 실행하게 `advanceSessionWake` 는 기다리는 행 가운데 그 때(`from`)인 것만 고친다.
 */
export interface AgendaStore
{
    /** 작업을 더한다. 그 테넌트에 없는 채널 · 조직 밖의 고친 이 · 조직 밖의 맡은 이면 `undefined` 다 */
    addPlanItem(tenantId: string, item: NewPlanItem): Promise<PlanItem | undefined>;
    /** 작업을 고친다. 없는 작업 · 조직 밖의 고친 이 · 맡은 이면 `undefined` 다 */
    updatePlanItem(tenantId: string, id: string, patch: PlanPatch): Promise<PlanItem | undefined>;
    /** 작업을 삭제한다. 없었으면 `false` 다 */
    removePlanItem(tenantId: string, id: string): Promise<boolean>;
    getPlanItem(tenantId: string, id: string): Promise<PlanItem | undefined>;
    /** 그 채널의 계획. 목록의 차례다 */
    listPlanItems(tenantId: string, channel: ChannelScope): Promise<ReadonlyArray<PlanItem>>;
    /** 그 스레드와 짝지은 작업들 */
    planItemsOfThread(tenantId: string, threadId: string): Promise<ReadonlyArray<PlanItem>>;

    /** 예약을 적는다. 그 테넌트에 없는 세션이면 `undefined` 다 */
    scheduleSessionWake(tenantId: string, wake: NewSessionWake): Promise<SessionWake | undefined>;
    /** 세션으로 좁히고 상태로 거른다. 때의 턴이다 */
    listSessionWakes(tenantId: string, filter?: { readonly sessionId?: string; readonly status?: SessionWakeStatus }): Promise<ReadonlyArray<SessionWake>>;
    /** 때가 온(`at <= now`) 기다리는 예약. 이른 것이 앞이다 */
    dueSessionWakes(tenantId: string, now: string): Promise<ReadonlyArray<SessionWake>>;
    /**
     * 실행한 예약을 넘긴다. `next` 가 있으면 기다림 그대로 다음 때로 옮기고 깬 수를 하나 올리며, 없으면 `status` 로 끝낸다. 기다리는 행이 아니거나 그 때가
     * `from` 이 아니면(다른 쪽이 먼저 실행했으면) `undefined` 다
     */
    advanceSessionWake(tenantId: string, id: string, step: { readonly from: string; readonly next?: string; readonly status: Exclude<SessionWakeStatus, "pending" | "cancelled">; readonly now: string }): Promise<SessionWake | undefined>;
    /** 기다리는 예약을 거둔다. 그 세션의 것이 아니거나 이미 끝났으면 `undefined` 다 */
    cancelSessionWake(tenantId: string, sessionId: string, id: string, now: string): Promise<SessionWake | undefined>;
}
