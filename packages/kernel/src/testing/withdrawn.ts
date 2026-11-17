/**
 * 녹화한 날에는 있었지만 지금은 제거한 시스템 도구(모델이 보는 이름). 녹화는 실물 기록이라 고치지 않으므로, 녹화의 호출을 지금의 도구 DB 와
 * 비교하는 테스트가 이 이름을 건너뛴다.
 *
 * - `mcp__os__summary_update`: 채널 요약(`.channel/요약.md`)을 고치던 도구. 2026-11-06 에 메모리 도구(`memory.*`)로 대체해 제거했다.
 */
export const WITHDRAWN_TOOLS: ReadonlySet<string> = new Set(["mcp__os__summary_update"]);
