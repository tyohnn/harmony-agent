/**
 * 앱 화면을 둘러싼 창의 글. 화면 안의 글은 앱이 갖는다.
 */
export const WIDGET_LABELS = {
    loading: "화면을 불러오는 중이에요",
    failed: "앱 화면을 띄우지 못했어요.",
    away: { fullscreen: "크게 보는 중이에요", pip: "작은 창으로 보는 중이에요" },
    backHere: "여기로 돌리기",
    toPip: "작은 창",
    toFullscreen: "크게 보기",
    close: "닫기",
    stateFailed: "화면 상태를 저장하지 못했어요.",
    pick: { title: "파일 고르기", empty: "이 대화에 올린 파일이 없어요.", choose: "고르기", cancel: "취소" },
} as const;
