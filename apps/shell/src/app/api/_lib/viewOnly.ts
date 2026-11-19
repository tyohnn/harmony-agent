/**
 * 다른 사람이 만든 프로젝트의 세션에서 손잡이를 눌렀을 때의 답(2026-11-18). 프로젝트는 만든 사람만 다루고 다른 조직원은 보기만 한다(커널의 `controlsSession`).
 * 화면은 몸의 `reason: "view-only"` 로 갈래를 선택한다.
 */
export const viewOnlyResponse = (doing: string): Response => Response.json({ error: `프로젝트를 만든 사람만 ${doing} 수 있어요.`, reason: "view-only" }, { status: 403 });

/**
 * 다른 사람이 만든 프로젝트의 코디네이터가 쓰는 에이전트(정의)를 고치거나 보관하려 할 때의 글(보안 리뷰 2026-11-18, 커널의 `controlsAgent`).
 * 그 정의를 바꾸면 그 프로젝트의 다음 세션이 만든 사람의 연결로 그 지시를 따른다.
 */
export const OTHERS_PROJECT_AGENT = (doing: string): string => `다른 사람이 만든 프로젝트가 쓰는 에이전트라 그 사람만 ${doing} 수 있어요.`;
