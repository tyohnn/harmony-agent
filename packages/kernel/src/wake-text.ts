/**
 * 코디네이터의 채널 세션을 실행하는 항상 같은 말(10c-5). 스레드의 턴이 끝났다는 알림이 오면 이 말로 한 턴을 연다(`channel-session.ts`).
 *
 * ⚠ 녹화 재생은 턴의 말로 녹화를 찾는다(`recordings.ts` 의 `findTurn`). 이 말을 고치면 지난 녹화의 실행한 턴을 찾지 못하므로, 지난 말을
 *    `EARLIER_WAKE_TEXTS` 에 남겨 같은 말로 친다.
 */
// ⚠ 녹화의 말이라 옛 용어(차례)를 그대로 둔다. 고치면 지난 녹화를 찾지 못한다
export const WAKE_TEXT = [
    "스레드의 차례가 끝났다는 알림이 왔다. 브리핑의 「끝난 스레드」에서 누가 어느 스레드에서 무엇을 답했는지 읽는다.",
    "이어 맡길 일이 있으면 mcp__os__thread_send 나 mcp__os__thread_open 으로 전하고, 채널의 상태가 바뀌었으면 이 채널의 핵심 메모리(MEMORY.md)를 mcp__os__memory_str_replace 나 mcp__os__memory_create 로 고친다. 할 일이 없으면 한 줄로 답하고 끝낸다.",
].join("\n");

/** 지난 실행하는 말. 2026-11-06 에 없앤 `summary_update` 를 가리키던 말이다. 그날까지의 녹화가 이 말로 깨어 있다 */
export const EARLIER_WAKE_TEXTS: ReadonlyArray<string> = [
    [
        "스레드의 차례가 끝났다는 알림이 왔다. 브리핑의 「끝난 스레드」에서 누가 어느 스레드에서 무엇을 답했는지 읽는다.",
        "이어 맡길 일이 있으면 mcp__os__thread_send 나 mcp__os__thread_open 으로 전하고, 채널의 상태가 바뀌었으면 mcp__os__summary_update 로 요약을 고친다. 할 일이 없으면 한 줄로 답하고 끝낸다.",
    ].join("\n"),
];

/** 녹화의 말이 이번 말과 같은 말인가. 실행하는 말은 지난 말도 같은 말로 친다 */
export const sameSaid = (recorded: string, said: string): boolean =>
{
    const left = recorded.trim();
    const right = said.trim();

    if (left === right)
    {
        return true;
    }

    const wakes = [WAKE_TEXT, ...EARLIER_WAKE_TEXTS].map((text) => text.trim());

    return wakes.includes(left) && wakes.includes(right);
};
