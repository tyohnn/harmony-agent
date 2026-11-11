/**
 * 화면 댓글을 다시 읽는 간격(2026-11-11, 6단계). 댓글은 세션의 사건이 아니라(모델 · 앱의 웹훅에 가지 않는다) 사건의 흐름으로 밀어 주지 않고,
 * 보는 동안 창이 몇 초마다 다시 읽는다. 서버를 여럿 띄워도 장부만 읽으면 되어 그대로 돈다.
 *
 * ⚠ 탭이 가려졌거나 세션에 선 앱 화면이 없으면 읽지 않는다. 보지 않는 동안 창구를 두드리지 않는다.
 */
export const COMMENT_POLL_MS = 4_000;

export const commentPollMs = ({ visible, widgets }: { readonly visible: boolean; readonly widgets: number }): number | undefined =>
    (visible && widgets > 0 ? COMMENT_POLL_MS : undefined);
