import type { CaptureStatus, MemoryCapture, NewCapture } from "./memory-capture";

/**
 * Store 포트 가운데 메모리의 날것(capture, 2026-11-06). 조직 하나 · 키(`originRef`) 하나에 한 줄이다. `Store` 가 이 포트를 함께 든다.
 *
 * ⚠ 같은 키를 다시 넣으면 넣지 않고 `undefined` 다. 날것의 고용한 에이전트는 그 조직의 고용한 에이전트여야 한다(Postgres 는 외래 키가 지킨다).
 * ⚠ **잡기(`claimCaptures`)는 서버가 여럿이어도 한 날것을 한 번만 내준다.** 기다리는 것과, `staleBefore` 보다 먼저 잡혔는데 아직 `compiling` 인 것을
 *    오래된 차례로 잡아 `compiling` 으로 바꾸고 잡은 횟수를 하나 올린다. Postgres 는 `for update skip locked` 로 지킨다.
 * ⚠ 끝내기(`settleCapture`)는 `compiling` 인 줄만 바꾼다. 늦게 끝난 정리기가 다른 정리기가 다시 잡은 줄을 덮지 않게, 잡은 때(`claimedAt`)가 같아야 한다.
 */
export interface CaptureStore
{
    addCapture(tenantId: string, capture: NewCapture): Promise<MemoryCapture | undefined>;
    claimCaptures(tenantId: string, claim: { readonly limit: number; readonly now: string; readonly staleBefore: string }): Promise<ReadonlyArray<MemoryCapture>>;
    settleCapture(tenantId: string, id: string, settle: { readonly claimedAt: string; readonly status: Exclude<CaptureStatus, "compiling">; readonly now: string; readonly error?: string }): Promise<boolean>;
    /** 최근 것부터 */
    listCaptures(tenantId: string, filter?: { readonly status?: CaptureStatus; readonly limit?: number }): Promise<ReadonlyArray<MemoryCapture>>;
}
