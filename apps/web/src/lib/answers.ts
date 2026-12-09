/**
 * 승인 카드의 단추를 잠그는 규칙. 답을 넘기기 시작한 질문은 잠그고, 넘기지 못했을 때만 푼다.
 *
 * ⚠ **답을 넘긴 뒤에도 잠금을 풀지 않는다.** 카드는 `permission.answered` 이벤트가 와야 거두어진다. 그 이벤트는 SSE 로 오고 답의
 *    응답은 fetch 로 오므로 둘 가운데 무엇이 먼저 닿을지 정해져 있지 않다. 응답이 먼저 와서 단추가 풀리면 같은 카드를 한 번 더
 *    누를 수 있고, 두 번째 답은 404 로 돌아오며, 사람은 다음 카드에 답한 줄 안다. 그래서 잠근 질문은 이벤트가 카드를 거둘 때까지
 *    그대로 둔다.
 * ⚠ 질문 번호는 세션 안에서 겹치지 않는다. 잠근 번호를 삭제하지 않고 두어도 다른 카드가 잠기지 않는다.
 */
export type AnswerLocks = ReadonlySet<string>;

/** 답을 넘기기 시작한다. 이미 잠긴 질문이면 `undefined` 를 돌려주어 같은 질문에 두 번 답하지 않게 한다 */
export const lockAnswer = (locks: AnswerLocks, requestId: string): AnswerLocks | undefined =>
    (locks.has(requestId) ? undefined : new Set([...locks, requestId]));

/** 답을 넘긴 결과로 잠금을 고친다. 넘겼으면 그대로 두고, 넘기지 못했으면 그 질문만 풀어 다시 누를 수 있게 한다 */
export const settleAnswer = (locks: AnswerLocks, requestId: string, ok: boolean): AnswerLocks =>
    (ok || !locks.has(requestId) ? locks : new Set([...locks].filter((locked) => locked !== requestId)));
