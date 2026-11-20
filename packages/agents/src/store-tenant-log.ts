import type { NewTenantEvent, TenantEvent } from "./tenant-log";

/**
 * Store 포트 가운데 조직의 이벤트 로그와 소비자의 커서(2026-11-19). `Store` 가 이 포트를 함께 든다.
 *
 * ⚠ **번호는 조직마다 1부터 빈틈없이 센다.** 덧붙이기는 조직의 머리 줄을 올리는 것과 한 번에 하고, 같은 조직의 덧붙이기는 머리 줄에서 줄을 선다.
 *    그래서 커밋된 차례와 번호의 차례가 같고, 커서 뒤를 읽어도 늦게 커밋된 줄을 건너뛰지 않는다.
 * ⚠ **로그는 덧붙이기만 한다.** 보관 기한이 지난 줄을 지우는 것(`pruneTenantEvents`) 말고는 고치지 않는다. 지운 줄보다 앞의 커서로 읽으면
 *    「다시 맞추기(`reset`)」가 온다. 머리 번호는 지워도 줄지 않는다.
 * ⚠ 커서는 (소비자, 조직)마다 한 줄이고, 저장된 값이 `from` 일 때만 넘어간다. 두 소비자가 함께 넘겨도 한 번만 넘는다.
 */
export interface TenantLogRead
{
    readonly events: ReadonlyArray<TenantEvent>;
    /** 지금 그 조직의 머리 번호(마지막으로 덧붙인 번호, 없으면 0) */
    readonly head: number;
    /** 커서 뒤의 이벤트 가운데 지운 것이 있거나 커서가 머리보다 앞서 있다. 받는 쪽은 처음부터 다시 맞추고 커서를 머리로 옮긴다 */
    readonly reset: boolean;
    /**
     * 이번 읽기가 지나간 마지막 번호(읽은 줄이 없으면 `after`). 받는 쪽은 이 번호로 커서를 옮긴다. 이 코드가 모르는 종류의 줄은 `events` 에서 빠지므로
     * `events` 의 마지막 번호로 옮기면 모르는 종류만 있는 쪽에서 커서가 멈춘다
     */
    readonly through: number;
}

export interface TenantLogStore
{
    /** 이벤트 하나를 덧붙이고 받은 번호와 함께 돌려준다 */
    appendTenantEvent(tenantId: string, event: NewTenantEvent): Promise<TenantEvent>;
    /** 커서(`after`) 뒤의 이벤트를 번호 차례로 `limit`(기본 100)개까지 준다. 커서와 같은 번호는 들어가지 않는다 */
    readTenantEvents(tenantId: string, after: number, limit?: number): Promise<TenantLogRead>;
    /** 모든 조직에서 때(`at`)가 `before` 보다 앞선 이벤트를 지우고 지운 수를 준다. 시계가 보관 기한(7일)으로 호출한다 */
    pruneTenantEvents(before: string): Promise<number>;
    /** 그 소비자의 커서. 적은 적이 없으면 0 이다 */
    readLogCursor(consumer: string, tenantId: string): Promise<number>;
    /** 저장된 값이 `from` 일 때만 `to` 로 넘기고 `true` 다. 다른 소비자가 먼저 넘겼으면 `false` 다 */
    advanceLogCursor(consumer: string, tenantId: string, from: number, to: number): Promise<boolean>;
}
