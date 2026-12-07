import type { SessionEvent } from "@os-playground/session";

/**
 * 세션 화면에서 **서버가 그린 값**(사이드 패널의 메모리)을 다시 읽어야 하는 때를 알리는 수(2026-11-12).
 *
 * ⚠ 대화 자체는 이벤트(SSE)로 그려지므로 이벤트마다 읽지 않는다. 턴이 끝나거나(끝남 · 실패 · 멈춤) 기억을 적었을 때만 센다.
 *    수가 늘면 화면이 `router.refresh()` 로 서버가 그린 값을 맞춘다(`components/session/useServerRefresh.ts`).
 */
const SETTLING: ReadonlySet<string> = new Set(["session.finished", "session.failed", "turn.interrupted", "memory.written"]);

export const serverDrawnSignal = (events: ReadonlyArray<SessionEvent>): number => events.filter((event) => SETTLING.has(event.kind)).length;
