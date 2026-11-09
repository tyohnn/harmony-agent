/**
 * 앱 화면을 둘러싼 창의 글. 화면 안의 글은 앱이 갖는다.
 */
export const WIDGET_LABELS = {
    loading: "화면을 불러오는 중이에요",
    failed: "앱 화면을 띄우지 못했어요.",
    away: { panel: "옆에서 보는 중이에요", fullscreen: "크게 보는 중이에요", pip: "작은 창으로 보는 중이에요" },
    backHere: "여기로 돌리기",
    toPanel: "옆에 열기",
    panel: { title: "앱", label: "앱 화면" },
    toPip: "작은 창",
    toFullscreen: "크게 보기",
    close: "닫기",
    stateFailed: "화면 상태를 저장하지 못했어요.",
    pick: { title: "파일 고르기", empty: "이 대화에 올린 파일이 없어요.", choose: "고르기", cancel: "닫기" },
    link: { title: "이 링크를 열까요?", body: (app: string) => `${app}에서 새 탭으로 이 주소를 열려고 해요.`, open: "열기", close: "닫기" },
    back: "뒤로",
    openInApp: "앱에서 열기",
} as const;
