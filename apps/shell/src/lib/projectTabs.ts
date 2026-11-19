import { isMemoryEntryPath } from "./memoryShown";
import type { Params } from "./urlState";

/**
 * 프로젝트 화면 오른쪽 사이드 패널의 탭(2026-11-18). 머리 툴바에 「세션 · 에이전트 · 드라이브 · 앱 · 설정」 순서로 선다.
 *
 * ⚠ 서버가 따로 읽을 것이 있는 탭(앱 · 설정)만 주소(`?tab=`)에 둔다(`.claude/rules/data-fetching.md`). 그 탭을 누르면 주소를 옮겨 서버가 그 탭의 값을 읽고,
 *   다른 탭으로 옮기거나 패널을 닫으면 서버에 묻지 않고 주소에서 걷는다. 세션 · 에이전트 · 드라이브는 화면을 그릴 때 이미 읽은 값이라 화면의 상태로만 둔다.
 * ⚠ 앱 탭의 주소(`?tab=apps`)는 「연결하기」가 인가 서버에 다녀와 돌아오는 곳이기도 하다. 돌아오면 앱 탭을 연 채로 서고 결과가 그 줄에 선다.
 * ⚠ 주소가 파일을 가리키면(`?file=`) 드라이브 탭으로 연다. 메모리 파일이면 드라이브 탭 안의 「메모리」, 아니면 「파일」이다.
 */
export const PROJECT_TABS = ["sessions", "agents", "drive", "apps", "settings"] as const;

export type ProjectTab = typeof PROJECT_TABS[number];

/** 서버가 값을 읽는 탭. 주소의 `?tab=` 에 서는 값이다 */
export const SERVER_TABS = ["apps", "settings"] as const satisfies ReadonlyArray<ProjectTab>;

export type ServerTab = typeof SERVER_TABS[number];

export const TAB_PARAM = "tab";

const serverTab = (tab: ProjectTab | undefined): tab is ServerTab => SERVER_TABS.some((item) => item === tab);

/** 주소의 서버 탭. 없거나 모르는 값이면 `undefined` 다 */
export const serverTabFrom = (params: Params): ServerTab | undefined =>
{
    const value = params.get(TAB_PARAM);

    return SERVER_TABS.find((item) => item === value);
};

/** 화면을 처음 그릴 때 연 탭. 주소의 서버 탭 → 연 파일(드라이브) → 「세션」 차례다 */
export const initialTab = (params: Params): ProjectTab =>
    serverTabFrom(params) ?? (params.get("file") === null ? "sessions" : "drive");

/** 탭을 바꿀 때(닫으면 `undefined`) 주소에 적을 값과, 서버가 다시 읽어야 하는지 */
export const tabChange = (tab: ProjectTab | undefined): { readonly changes: Readonly<Record<string, string | undefined>>; readonly load: boolean } =>
    serverTab(tab) ? { changes: { [TAB_PARAM]: tab }, load: true } : { changes: { [TAB_PARAM]: undefined }, load: false };

export type DriveView = "files" | "memory";

/** 드라이브 탭 안에서 처음 연 쪽. 주소의 파일이 메모리 파일이면 「메모리」다 */
export const driveViewFor = (opened: { readonly path: string; readonly from?: string } | undefined): DriveView =>
    opened !== undefined && opened.from === undefined && isMemoryEntryPath(opened.path) ? "memory" : "files";
