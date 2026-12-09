import { isMemoryEntryPath } from "./memoryShown";
import type { Params } from "./urlState";

/**
 * 프로젝트 화면 오른쪽 사이드 패널의 탭(2026-11-18). 「세션 · 보드 · 에이전트 · 컨텍스트 · 예정됨 · 앱」 순서로 선다(보드는 2026-11-23).
 * 2026-12-09 에 가운데 머리 툴바에서 사이드 패널의 머리 한 줄로 옮기고, 클로드 데스크톱 앱 Code 탭을 따라 「드라이브」와 「설정」을 다시 나눴다:
 * 「컨텍스트」는 지침(목적 · 규칙) · 파일 · 메모리, 「예정됨」은 프로젝트의 트리거(스케줄러 · 웹훅 · 앱 이벤트)다. 옛 주소 `?tab=settings` 는 컨텍스트로 연다.
 *
 * ⚠ 서버가 따로 읽을 것이 있는 탭(컨텍스트 · 예정됨 · 앱)만 주소(`?tab=`)에 둔다(`.claude/rules/data-fetching.md`). 그 탭을 누르면 주소를 옮겨 서버가 그 탭의 값을 읽고,
 *   다른 탭으로 옮기거나 패널을 닫으면 서버에 묻지 않고 주소에서 걷는다. 세션 · 에이전트는 화면을 그릴 때 이미 읽은 값이라 화면의 상태로만 둔다.
 * ⚠ 앱 탭의 주소(`?tab=apps`)는 「연결하기」가 인가 서버에 다녀와 돌아오는 곳이기도 하다. 돌아오면 앱 탭을 연 채로 서고 결과가 그 줄에 선다.
 * ⚠ 주소가 파일을 가리키면(`?file=`) 컨텍스트 탭으로 연다. 메모리 파일이면 그 안 드라이브의 「메모리」, 아니면 「파일」이다.
 * ⚠ **보드 탭은 서버에 묻지 않고 주소에 둔다**(`?tab=board`, 연 작업은 `?task=`, 2026-11-23 사람의 결정: 열린 스레드 · 탭은 주소에 둔다). 보드의 값은 채널을 읽을 때
 *   함께 읽어(`loadChannel`) 다시 읽을 것이 없고, 링크와 뒤로 가기가 연 작업을 되살리면 된다. 보드 밖으로 옮기면 연 작업(`?task=`)도 걷는다.
 */
export const PROJECT_TABS = ["sessions", "board", "agents", "context", "scheduled", "apps"] as const;

export type ProjectTab = typeof PROJECT_TABS[number];

/** 서버가 값을 읽는 탭. 주소의 `?tab=` 에 서는 값이다 */
export const SERVER_TABS = ["apps", "context", "scheduled"] as const satisfies ReadonlyArray<ProjectTab>;

/** 옛 주소의 탭 이름과 그 칸들이 옮겨 간 탭(2026-12-09) */
const LEGACY_TABS: Readonly<Record<string, ServerTab>> = { settings: "context" };

export type ServerTab = typeof SERVER_TABS[number];

export const TAB_PARAM = "tab";

/** 보드 탭에 연 작업의 번호 */
export const TASK_PARAM = "task";

const BOARD = "board";

const serverTab = (tab: ProjectTab | undefined): tab is ServerTab => SERVER_TABS.some((item) => item === tab);

/** 주소의 서버 탭. 없거나 모르는 값이면 `undefined` 다 */
export const serverTabFrom = (params: Params): ServerTab | undefined =>
{
    const value = params.get(TAB_PARAM);

    return SERVER_TABS.find((item) => item === value) ?? (value === null ? undefined : LEGACY_TABS[value]);
};

/** 화면을 처음 그릴 때 연 탭. 주소의 보드(`?tab=board` · `?task=`) → 서버 탭 → 연 파일(컨텍스트) → 「세션」 차례다 */
export const initialTab = (params: Params): ProjectTab =>
{
    if (params.get(TAB_PARAM) === BOARD || params.get(TASK_PARAM) !== null)
    {
        return BOARD;
    }

    return serverTabFrom(params) ?? (params.get("file") === null ? "sessions" : "context");
};

/** 탭을 바꿀 때(닫으면 `undefined`) 주소에 적을 값과, 서버가 다시 읽어야 하는지 */
export const tabChange = (tab: ProjectTab | undefined): { readonly changes: Readonly<Record<string, string | undefined>>; readonly load: boolean } =>
{
    if (tab === BOARD)
    {
        return { changes: { [TAB_PARAM]: BOARD }, load: false };
    }

    return serverTab(tab) ? { changes: { [TAB_PARAM]: tab, [TASK_PARAM]: undefined }, load: true } : { changes: { [TAB_PARAM]: undefined, [TASK_PARAM]: undefined }, load: false };
};

export type DriveView = "files" | "memory";

/** 컨텍스트 탭의 드라이브에서 처음 연 쪽. 주소의 파일이 메모리 파일이면 「메모리」다 */
export const driveViewFor = (opened: { readonly path: string; readonly from?: string } | undefined): DriveView =>
    opened !== undefined && opened.from === undefined && isMemoryEntryPath(opened.path) ? "memory" : "files";
