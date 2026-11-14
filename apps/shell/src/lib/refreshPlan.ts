/**
 * 바뀌었다는 신호(채널 · 실행 기록 · 셸 둘레)가 호출하는 다시 그리기(`router.refresh()`)의 때를 정하는 규칙(2026-11-12).
 *
 * - 가까이 온 신호는 한 번으로 모은다. 쓰기 하나가 셸 신호와 채널 신호를 함께 울리므로 `SETTLE_MS` 만큼 기다려 겹친 신호를 합친다.
 * - 다시 그리기 사이는 `REFRESH_GAP_MS` 를 둔다. 턴이 실행되는 동안 이벤트마다 신호가 와도 레이아웃 전체를 쉴 새 없이 다시 읽지 않는다.
 *
 * ⚠ 그사이 다른 화면으로 옮겼어도 다시 그린다. 사이드바(레이아웃)는 화면을 옮겨도 다시 읽지 않아, 건너뛰면 새 프로젝트가 사이드바에 서지 않는다.
 *    다시 그리기는 Next 의 줄에서 진행 중인 이동 뒤에 서므로 그 이동을 덮지 않는다.
 */
export const SETTLE_MS = 250;

export const REFRESH_GAP_MS = 1000;

/** 지금 신호가 왔을 때 다시 그리기까지 기다릴 시간. 마지막으로 다시 그린 때가 없으면 모으는 시간만 기다린다 */
export const refreshDelay = (now: number, lastAt: number | undefined): number =>
    Math.max(SETTLE_MS, lastAt === undefined ? 0 : lastAt + REFRESH_GAP_MS - now);
