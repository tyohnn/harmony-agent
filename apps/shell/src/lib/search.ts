import { paths } from "./paths";

/**
 * 검색 다이얼로그의 규칙. 실물 앱의 검색 다이얼로그를 따른다(화면 사진, 2026-11-04).
 *
 * - 유형 탭: 전체 · 채팅 · 프로젝트 · 세션 · 작업 · 예약됨. 실물의 「아티팩트」 탭은 이 다이얼로그에서 뺐다(사람의 요청).
 * - ← · → 로 유형을 바꾸고, 끝에서는 반대쪽 끝으로 돌아간다.
 * - 「최근 항목」은 선택한 유형의 것만 보이고, 「작업」(새로 만들기)은 「전체」에서만 보인다.
 *
 * ⚠ 이 다이얼로그에 채팅 · 작업 · 예약됨은 아직 없다. 그 탭은 빈 목록을 보인다.
 */
export const SEARCH_TABS = [
    { key: "all", label: "전체" },
    { key: "chat", label: "채팅" },
    { key: "project", label: "프로젝트" },
    { key: "session", label: "세션" },
    { key: "task", label: "작업" },
    { key: "scheduled", label: "예약됨" },
] as const;

export type SearchTab = (typeof SEARCH_TABS)[number]["key"];

export interface SearchItem
{
    readonly kind: "session" | "project";
    readonly id: string;
    readonly title: string;
    readonly pinned: boolean;
}

export const nextTab = (tab: SearchTab, step: 1 | -1): SearchTab =>
{
    const index = SEARCH_TABS.findIndex((candidate) => candidate.key === tab);
    const next = (index + step + SEARCH_TABS.length) % SEARCH_TABS.length;

    return SEARCH_TABS[next]?.key ?? "all";
};

/** 찾는 말이 없을 때 「최근 항목」에 보이는 수. 실물은 다섯을 보인다(화면 사진) */
export const RECENT_LIMIT = 5;

/**
 * 선택한 유형의 최근 항목. 「전체」는 세션과 프로젝트를 섞되 받은 턴(최근 것이 앞)을 지킨다.
 * 찾는 말이 없으면 앞의 다섯만, 있으면 모두 내놓는다. 거르는 일은 검색 창(cmdk)이 한다.
 */
export const recentItems = (items: ReadonlyArray<SearchItem>, tab: SearchTab, query = ""): ReadonlyArray<SearchItem> =>
{
    const ofTab = tab === "all" ? items : items.filter((item) => item.kind === tab);

    return query.trim() === "" ? ofTab.slice(0, RECENT_LIMIT) : ofTab;
};

export const showsActions = (tab: SearchTab): boolean => tab === "all";

/** 「화면」 그룹의 줄 하나 */
export interface ScreenItem
{
    readonly label: string;
    readonly href: string;
}

/**
 * 「화면」 그룹: 에이전트 탐색과 에이전트 만들기. 에이전트 겹의 하위 메뉴는 2026-11-11 에 없앴다.
 * 선택한 유형이 「전체」일 때만 보이고, 검색어가 없을 때도 모두 보인다(많지 않아 다섯으로 줄이지 않는다).
 */
const SCREENS: ReadonlyArray<ScreenItem> = [{ label: "에이전트", href: paths.agents() }, { label: "에이전트 만들기", href: paths.newAgent() }];

export const screenItems = (tab: SearchTab): ReadonlyArray<ScreenItem> => (tab === "all" ? SCREENS : []);
