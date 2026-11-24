import type { NewSessionWake, SessionWake, SessionWakeStatus } from "./session-wake";

/**
 * Store 포트 가운데 세션을 잇는 예약(`session_wake`, 2026-11-06). `Store` 가 이 포트를 함께 든다.
 *
 * ⚠ 채널의 계획(`plan_item`)은 2026-11-23 에 프로젝트 보드의 뿌리 작업으로 옮겨(`20261123002000_plan_items_to_tasks.sql`) 더 읽고 쓰지 않고, 표는 `20261124001000_drop_old_tables.sql` 이 지웠다.
 * ⚠ 예약은 세션이 그 테넌트의 것인지만 지킨다. 실행하는 쪽이 둘이어도 한 번만 실행하게 `advanceSessionWake` 는 기다리는 행 가운데 그 때(`from`)인 것만 고친다.
 */
export interface AgendaStore
{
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
