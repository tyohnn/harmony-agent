import type { SessionEvent } from "./events";

/**
 * DM 스레드가 끝났는지(2026-11-08, `docs/decisions/2026-11-08-배포-없이-연-세션을-걷고-기본-에이전트-하모니와의-DM-으로-두며-DM-은-채널-모양이다.md`).
 *
 * ⚠ **끝남은 DB 의 표가 아니라 그 스레드의 이벤트에서 읽는다.** 채널의 끝남 표(`thread_closure`)는 채널 메시지에 묶여 있어 DM 스레드를 받지 못한다.
 *    마지막 사용자 메시지 뒤에 스레드의 에이전트가 `thread.done` 을 호출해 성공했거나 사람이 「완료하기」(`thread.completed`)를 눌렀으면 끝났고, 그 뒤에
 *    사람이 말하면 다시 열린다.
 * ⚠ 하위 에이전트가 호출한 도구는 세지 않는다. 스레드를 맡은 에이전트의 판단이 아니다.
 */
export const THREAD_DONE_TOOL = "mcp__os__thread_done";

export const threadDone = (events: ReadonlyArray<SessionEvent>): boolean =>
{
    const lastSaid = events.map((event) => event.kind).lastIndexOf("user.said");
    const after = events.slice(lastSaid + 1);
    const calls = new Set(after.flatMap((event) => (event.kind === "tool.called" && event.name === THREAD_DONE_TOOL && event.parentToolUseId === undefined ? [event.toolUseId] : [])));

    return after.some((event) => event.kind === "thread.completed" || (event.kind === "tool.returned" && !event.isError && calls.has(event.toolUseId)));
};
