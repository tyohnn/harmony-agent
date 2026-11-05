import type { SpaceScope } from "@os-playground/agents";
import { Bot, Clock, Layers } from "@os-playground/ui/icons";

import { spaceParam } from "./drive";

/**
 * 라우트를 만드는 단 한 곳.
 *
 * ⚠ **절대 경로를 문자열로 박지 않는다.** 주소 형태가 바뀌는 날 전수 검사를 하게 되고, 하나를 빠뜨리면
 *    그 링크만 조용히 깨진다. 메뉴와 리다이렉트가 조립하는 고리가 모두 이 헬퍼를 지난다.
 */
const enc = encodeURIComponent;

export const paths = {
    home: (): string => "/sessions",
    sessions: (): string => "/sessions",
    session: (id: string): string => `/sessions/${enc(id)}`,
    projects: (): string => "/projects",
    project: (id: string): string => `/projects/${enc(id)}`,
    scheduled: (): string => "/scheduled",
    agents: (): string => "/agents",
    newAgent: (): string => "/agents/new",
    agent: (id: string): string => `/agents/${enc(id)}`,
    teams: (): string => "/teams",
    team: (id: string): string => `/teams/${enc(id)}`,
    /** 이 정의로 배포를 만드는 화면 */
    deploy: (agentId: string): string => `/agents/${enc(agentId)}/deploy`,
    /** 새 세션을 열고 목록을 읽는 창구 */
    sessionsApi: (project?: string): string => (project === undefined ? "/api/sessions" : `/api/sessions?project=${enc(project)}`),
    /** 세션 하나의 꼬리표(이름 · 보관 · 고정 · 지우기) */
    sessionApi: (id: string): string => `/api/sessions/${enc(id)}`,
    /** 세션의 사건이 흘러나오는 창구(SSE) */
    eventsApi: (id: string): string => `/api/sessions/${enc(id)}/events`,
    /** 승인의 답을 넘기는 창구 */
    permissionsApi: (id: string): string => `/api/sessions/${enc(id)}/permissions`,
    /** 세션에 이어 말하는 창구 */
    messagesApi: (id: string): string => `/api/sessions/${enc(id)}/messages`,
    interruptApi: (id: string): string => `/api/sessions/${enc(id)}/interrupt`,
    queueApi: (id: string, queueId: string): string => `/api/sessions/${enc(id)}/queue/${enc(queueId)}`,
    /** 백그라운드 작업 하나를 멈추는 창구 */
    taskStopApi: (id: string, taskId: string): string => `/api/sessions/${enc(id)}/tasks/${enc(taskId)}/stop`,
    filesApi: (id: string): string => `/api/sessions/${enc(id)}/files`,
    fileContentApi: (id: string, path: string): string => `/api/sessions/${enc(id)}/files/content?path=${enc(path)}`,
    fileRawApi: (id: string, path: string): string => `/api/sessions/${enc(id)}/files/raw?path=${enc(path)}`,
    capabilitiesApi: (): string => "/api/capabilities",
    projectsApi: (): string => "/api/projects",
    projectApi: (id: string): string => `/api/projects/${enc(id)}`,
    /** 이 인스턴스로 새 세션을 여는 주소 */
    sessionsAs: (instanceId: string): string => `/sessions?instance=${enc(instanceId)}`,
    agentsApi: (): string => "/api/agents",
    agentApi: (id: string): string => `/api/agents/${enc(id)}`,
    agentSessionsApi: (id: string): string => `/api/agents/${enc(id)}/sessions`,
    hireApi: (id: string): string => `/api/agents/${enc(id)}/instances`,
    instancesApi: (): string => "/api/instances",
    runDeploymentApi: (id: string): string => `/api/deployments/${enc(id)}/run`,
    /** 배포 하나. 웹훅이 이을 곳을 바꾼다 */
    deploymentApi: (id: string): string => `/api/deployments/${enc(id)}`,
    /** 배포의 상태 바꾸기(일시 중지 · 다시 시작 · 보관) */
    deploymentStatusApi: (id: string, action: "pause" | "unpause" | "archive"): string => `/api/deployments/${enc(id)}/${action}`,
    deploymentRunsApi: (id: string): string => `/api/deployments/${enc(id)}/runs`,
    deploymentSecretApi: (id: string): string => `/api/deployments/${enc(id)}/secret`,
    /** 배포를 깨우는 들어오는 웹훅의 주소(앞에 서버의 origin 을 붙인다) */
    deploymentHooksApi: (id: string): string => `/api/deployments/${enc(id)}/hooks`,
    /** 배포를 깨우는 앱 이벤트: 설치한 앱마다 보내는 이벤트와 이 배포의 구독 */
    deploymentAppEventsApi: (id: string): string => `/api/deployments/${enc(id)}/app-events`,
    /** 앱 하나의 구독(`PUT` 으로 구독하거나 바꾸고 `DELETE` 로 끊는다) */
    deploymentAppEventApi: (id: string, appId: string): string => `/api/deployments/${enc(id)}/app-events/${enc(appId)}`,
    instanceMemoryApi: (id: string): string => `/api/instances/${enc(id)}/memory`,
    /** 설치한 앱의 목록과 설치 */
    appsApi: (): string => "/api/apps",
    /** 앱 서버의 화면 틀. 세션을 주면 그 세션을 읽는 열쇠를 함께 받는다 */
    appResourceApi: (appId: string, uri: string, sessionId: string): string => `/api/apps/${enc(appId)}/resource?uri=${enc(uri)}&session=${enc(sessionId)}`,
    /** 화면이 부른 도구를 그 앱 서버로 넘기는 창구 */
    appToolsApi: (appId: string): string => `/api/apps/${enc(appId)}/tools`,
    /** 화면이 세션에 하는 일(말 보내기 · 문맥 붙이기 · 화면 상태) */
    widgetApi: (sessionId: string, toolUseId: string): string => `/api/sessions/${enc(sessionId)}/widgets/${enc(toolUseId)}`,
    teamsApi: (): string => "/api/teams",
    teamApi: (id: string): string => `/api/teams/${enc(id)}`,
    teamMembersApi: (id: string): string => `/api/teams/${enc(id)}/members`,
    teamLeadApi: (id: string): string => `/api/teams/${enc(id)}/lead`,
    /** 프로젝트에 함께하는 팀 · 진행 담당 · 초대한 이 */
    projectStaffingApi: (id: string): string => `/api/projects/${enc(id)}/staffing`,
    projectInviteesApi: (id: string): string => `/api/projects/${enc(id)}/invitees`,
    projectCoordinatorApi: (id: string): string => `/api/projects/${enc(id)}/coordinator`,
    /** 공간 하나의 지금 파일 */
    driveApi: (space: SpaceScope): string => `/api/drive?space=${enc(spaceParam(space))}`,
    /** 파일 하나를 읽는 주소(경로를 주면)와 새 판을 쓰는 주소(주지 않으면) */
    driveFileApi: (space: SpaceScope, path?: string): string => `/api/drive/file?space=${enc(spaceParam(space))}${path === undefined ? "" : `&path=${enc(path)}`}`,
    driveHistoryApi: (space: SpaceScope, path: string): string => `/api/drive/history?space=${enc(spaceParam(space))}&path=${enc(path)}`,
};

/**
 * 사이드바의 위쪽 메뉴(새로 만들기 · 검색 아래). 서버와 클라이언트가 함께 읽는 순수 데이터다.
 *
 * ⚠ 요소(`<Link>`)로 빚는 일은 클라이언트 모듈(`(app)/_components/SessionNav.tsx`)이 한다. 아이콘은 컴포넌트 참조라
 *    서버에서 요소로 만들어 넘기면 직렬화되지 않는다.
 */
export const navigation: ReadonlyArray<{ readonly label: string; readonly note?: string; readonly href: string; readonly icon: typeof Bot }> = [
    { label: "프로젝트", note: "베타", href: paths.projects(), icon: Layers },
    { label: "예약됨", href: paths.scheduled(), icon: Clock },
    { label: "에이전트", href: paths.agents(), icon: Bot },
];

/** 세션 화면의 주소에서 세션 번호를 꺼낸다. 세션 화면이 아니면 `undefined` */
export const sessionIdOf = (pathname: string): string | undefined => /^\/sessions\/([^/]+)$/.exec(pathname)?.[1];

/** 프로젝트 화면의 주소에서 프로젝트 번호를 꺼낸다 */
export const projectIdOf = (pathname: string): string | undefined => /^\/projects\/([^/]+)$/.exec(pathname)?.[1];
