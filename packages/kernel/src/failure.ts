/**
 * 실패를 기록하는 두 도구. 커널 곳곳이 같은 문장을 되풀이하던 것을 모았다.
 *
 * ⚠ 실패를 빈 값으로 바꿀 때는 `loggedAs` 를 지난다. 기록 없이 `.catch(() => [])` 로 삼키면 실패가 「빈 목록」과 구별되지 않는다.
 */

/** 던져진 값을 사람이 읽을 한 줄로 바꾼다 */
export const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** 실패를 `[kernel] <무엇>` 으로 기록하고 `fallback` 으로 잇는 `.catch` 처리기 */
export const loggedAs = <A>(what: string, fallback: A) => (error: unknown): A =>
{
    console.error(`[kernel] ${what}: ${errorText(error)}`);

    return fallback;
};
