import type { SessionEvent } from "@os-playground/session";
import { THREAD_DONE_TOOL } from "@os-playground/session";

import { THREAD_OPEN_TOOL } from "./dmThreads";

/**
 * 세션 화면에서 **서버가 그린 값**(사이드 패널의 메모리 · DM 의 스레드 목록)을 다시 읽어야 하는 때를 알리는 수(2026-11-12).
 *
 * ⚠ 대화 자체는 이벤트(SSE)로 그려지므로 이벤트마다 읽지 않는다. 턴이 끝나거나(끝남 · 실패 · 멈춤), 기억을 적었거나, 스레드를 열고 · 보내고 · 끝냈을 때만 센다.
 *    수가 늘면 화면이 `router.refresh()` 로 서버가 그린 값을 맞춘다(`components/session/useServerRefresh.ts`).
 */
const SETTLING: ReadonlySet<string> = new Set(["session.finished", "session.failed", "turn.interrupted", "memory.written", "thread.completed"]);

const THREAD_TOOLS: ReadonlySet<string> = new Set([THREAD_OPEN_TOOL, "mcp__os__thread_send", THREAD_DONE_TOOL]);

export const serverDrawnSignal = (events: ReadonlyArray<SessionEvent>): number =>
{
    const threadCalls = new Set(events.flatMap((event) => (event.kind === "tool.called" && event.parentToolUseId === undefined && THREAD_TOOLS.has(event.name) ? [event.toolUseId] : [])));

    return events.filter((event) => SETTLING.has(event.kind) || (event.kind === "tool.returned" && threadCalls.has(event.toolUseId))).length;
};
