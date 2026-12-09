/**
 * 다른 사람이 만든 프로젝트의 세션에서 손잡이를 눌렀을 때의 답(2026-11-18). 프로젝트는 만든 사람만 다루고 다른 조직원은 보기만 한다(커널의 `controlsSession`).
 * 화면은 몸의 `reason: "view-only"` 로 갈래를 선택한다.
 */
export const viewOnlyResponse = (doing: string): Response => Response.json({ error: `프로젝트를 만든 사람만 ${doing} 수 있어요.`, reason: "view-only" }, { status: 403 });
