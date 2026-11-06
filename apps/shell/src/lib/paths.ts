import type { ChannelScope, SpaceScope } from "@os-playground/agents";
import { Blocks, Bot, Code, Cpu, Folder, LayoutDashboard, LayoutGrid, Layers, MessageSquare, Plus, Rocket, ShieldCheck, Users } from "@os-playground/ui/icons";

import { spaceParam } from "./drive";

/**
 * 라우트를 만드는 단 한 곳.
 *
 * ⚠ **절대 경로를 문자열로 박지 않는다.** 주소 형태가 바뀌는 날 전수 검사를 하게 되고, 하나를 빠뜨리면
 *    그 링크만 조용히 깨진다. 메뉴와 리다이렉트가 조립하는 고리가 모두 이 헬퍼를 지난다.
 */
const enc = encodeURIComponent;

/** 로그인 뒤 돌아갈 곳. 이 창 안의 경로만 받고 아니면 처음으로 간다(열린 넘겨주기를 막는다) */
export const safeNext = (given: string | null | undefined): string =>
    given !== null && given !== undefined && given.startsWith("/") && !given.startsWith("//") && !given.includes("\\") && !given.startsWith("/login") ? given : "/sessions";

export const paths = {
    home: (): string => "/sessions",
    /** 로그인. 들어간 뒤 돌아갈 곳(`next`)은 이 창 안의 경로만 받는다(`safeNext`) */
    login: (next?: string): string => (next === undefined ? "/login" : `/login?next=${enc(next)}`),
    /** 어느 조직의 구성원도 아닐 때 */
    noAccess: (): string => "/no-access",
    /** 어느 인증 어댑터인지와 로컬 어댑터의 시드 계정 */
    authApi: (): string => "/api/auth",
    loginApi: (): string => "/api/auth/login",
    logoutApi: (): string => "/api/auth/logout",
    /** 들어온 사람 · 지금 조직 · 속한 조직들 */
    meApi: (): string => "/api/me",
    /** 조직 바꾸기 */
    meOrgApi: (): string => "/api/me/org",
    sessions: (): string => "/sessions",
    session: (id: string): string => `/sessions/${enc(id)}`,
    projects: (): string => "/projects",
    project: (id: string): string => `/projects/${enc(id)}`,
    agents: (): string => "/agents",
    /** 에이전트 겹의 첫 화면 */
    agentsOverview: (): string => "/agents/overview",
    newAgent: (): string => "/agents/new",
    agent: (id: string): string => `/agents/${enc(id)}`,
    teams: (): string => "/teams",
    /** 팀 채널 */
    team: (id: string): string => `/teams/${enc(id)}`,
    /** 채널(팀 채널 · 프로젝트 채널). 메시지 번호를 주면 그 스레드 칸을 연 채로 연다 */
    channel: (channel: ChannelScope, threadId?: string): string =>
        `${channel.kind === "team" ? `/teams/${enc(channel.teamId)}` : `/projects/${enc(channel.projectId)}`}${threadId === undefined ? "" : `?thread=${enc(threadId)}`}`,
    /** 팀 설정(팀원 · 팀장 · 팀 공간) */
    teamSettings: (id: string): string => `/teams/${enc(id)}/settings`,
    /** 팀 템플릿 목록 */
    templates: (): string => "/teams/templates",
    /** 팀 템플릿 하나(구성 · 팀원 · 일정 · 공간 틀 · 판 내력) */
    template: (id: string): string => `/teams/templates/${enc(id)}`,
    /** 템플릿을 조직에 넣는 마법사 */
    injectTemplate: (id: string): string => `/teams/templates/${enc(id)}/inject`,
    /** 설치한 앱 */
    apps: (): string => "/apps",
    /** 앱 스토어(7c). 탭은 커넥터 · 앱이다 */
    store: (tab?: "connectors" | "apps"): string => (tab === undefined ? "/apps/store" : `/apps/store?tab=${tab}`),
    /** 스토어의 커넥터 하나 */
    storeConnector: (slug: string): string => `/apps/store/connectors/${enc(slug)}`,
    /** 개발자: 프로필 · 내 커넥터 · 내 앱 */
    dev: (): string => "/apps/dev",
    /** 스토어의 앱 하나 */
    storeApp: (slug: string): string => `/apps/store/${enc(slug)}`,
    /** 딥링크 「앱 열기」(ChatGPT 의 `?open_in_app`). 설치했으면 새 세션으로, 아니면 스토어로 간다 */
    openApp: (appId: string, prompt?: string): string => `/apps/open/${enc(appId)}${prompt === undefined ? "" : `?prompt=${enc(prompt)}`}`,
    /** 판 하나를 내는 화면 */
    submitVersion: (versionId: string): string => `/apps/dev/versions/${enc(versionId)}/submit`,
    /** 제출 하나(개발자와 심사자가 함께 본다) */
    submission: (id: string): string => `/apps/submissions/${enc(id)}`,
    /** 심사 대기열 */
    review: (): string => "/apps/review",
    /** 조직의 받은편지함(앱의 알림 · 에이전트의 보고). 메뉴에는 아직 자리가 없다 */
    inbox: (): string => "/inbox",
    /** 조직 드라이브의 공용 공간 */
    drive: (): string => "/drive",
    /** 조직 드라이브의 공간 하나 */
    driveSpace: (space: SpaceScope): string =>
        space.kind === "org" ? "/drive" : space.kind === "team" ? `/drive/teams/${enc(space.teamId)}` : `/drive/projects/${enc(space.projectId)}`,
    /** 배포로 연 세션 모두 */
    agentSessions: (): string => "/agents/sessions",
    /** 모든 에이전트의 배포 */
    deployments: (): string => "/agents/deployments",
    /** 이 정의로 배포를 만드는 화면 */
    deploy: (agentId: string): string => `/agents/${enc(agentId)}/deploy`,
    /** 환경(Console 의 Environments): 목록 · 만들기 · 하나 · 고치기 */
    environments: (): string => "/agents/environments",
    newEnvironment: (): string => "/agents/environments/new",
    environment: (id: string): string => `/agents/environments/${enc(id)}`,
    editEnvironment: (id: string): string => `/agents/environments/${enc(id)}/edit`,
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
    /** 환경의 목록과 만들기, 하나와 고치기 · 지우기, 보관하기 */
    environmentsApi: (): string => "/api/environments",
    environmentApi: (id: string): string => `/api/environments/${enc(id)}`,
    environmentArchiveApi: (id: string): string => `/api/environments/${enc(id)}/archive`,
    /** 배포의 컴퓨터: 지금 환경과 뜬 설정(`GET`), 새 설정으로 다시 띄우기(`POST`) */
    deploymentComputerApi: (id: string): string => `/api/deployments/${enc(id)}/computer`,
    /** 설치한 앱의 목록과 설치 */
    appsApi: (): string => "/api/apps",
    /** 설치한 앱 하나와 지우기 */
    appApi: (appId: string): string => `/api/apps/${enc(appId)}`,
    /** 앱 서버의 화면 틀. 세션을 주면 그 세션을 읽는 열쇠를 함께 받는다 */
    appResourceApi: (appId: string, uri: string, sessionId: string): string => `/api/apps/${enc(appId)}/resource?uri=${enc(uri)}&session=${enc(sessionId)}`,
    /** 화면이 부른 도구를 그 앱 서버로 넘기는 창구 */
    appToolsApi: (appId: string): string => `/api/apps/${enc(appId)}/tools`,
    /** 설치한 앱의 동의(동의 화면의 줄 · 동의 고치기) */
    appGrantsApi: (appId: string): string => `/api/apps/${enc(appId)}/grants`,
    /** 앱이 한 일 */
    appCallsApi: (appId: string): string => `/api/apps/${enc(appId)}/calls`,
    /** 스토어의 커넥터 탭과 커넥터 하나(`GET`) · 설치하기(`POST`) */
    storeConnectorsApi: (): string => "/api/store/connectors",
    storeConnectorApi: (slug: string): string => `/api/store/connectors/${enc(slug)}`,
    /** 설치한 앱에 API 키 넣기 */
    appKeyApi: (appId: string): string => `/api/apps/${enc(appId)}/key`,
    /** 부른 사람의 개발자 프로필 */
    publisherApi: (): string => "/api/dev/publisher",
    /** 내 커넥터(`GET`)와 등록하기(`POST`), 도메인 확인 · 다시 스캔 */
    devConnectorsApi: (): string => "/api/dev/connectors",
    devConnectorVerifyApi: (id: string): string => `/api/dev/connectors/${enc(id)}/verify`,
    devConnectorScanApi: (id: string): string => `/api/dev/connectors/${enc(id)}/scan`,
    /** 내 묶음(`GET`)과 ZIP 올리기(`POST`), 판 써 보기 · 검사 · 내기 */
    devAppsApi: (): string => "/api/dev/apps",
    devVersionInstallApi: (id: string): string => `/api/dev/versions/${enc(id)}/install`,
    devVersionChecksApi: (id: string): string => `/api/dev/versions/${enc(id)}/checks`,
    devVersionSubmitApi: (id: string): string => `/api/dev/versions/${enc(id)}/submit`,
    /** 제출 하나와 상태 옮기기 */
    submissionApi: (id: string): string => `/api/submissions/${enc(id)}`,
    submissionActionApi: (id: string, action: "withdraw" | "start" | "approve" | "reject" | "publish"): string => `/api/submissions/${enc(id)}/${action}`,
    reviewApi: (): string => "/api/review",
    /** 스토어의 앱 탭과 앱 하나(`GET`) · 설치하기(`POST`) */
    storeAppsApi: (): string => "/api/store/apps",
    storeAppApi: (slug: string): string => `/api/store/apps/${enc(slug)}`,
    /** 스토어 앱의 로고. 판 번호를 붙여 새 판이 게시되면 다시 받는다 */
    storeAppLogoApi: (slug: string, versionId: string): string => `/api/store/apps/${enc(slug)}/logo?v=${enc(versionId)}`,
    /** 딥링크 「앱 열기」가 갈 곳 */
    appOpenApi: (appId: string, prompt?: string): string => `/api/apps/${enc(appId)}/open${prompt === undefined ? "" : `?prompt=${enc(prompt)}`}`,
    /** 받은편지함과 알림 하나(읽음으로 적기) */
    inboxApi: (): string => "/api/inbox",
    notificationApi: (id: string): string => `/api/inbox/${enc(id)}`,
    /** 앱의 OAuth 연결: 상태 읽기(`GET`) · 연결하기(`POST`, 인가 주소를 돌려준다) · 연결 끊기(`DELETE`) */
    appConnectionApi: (appId: string): string => `/api/apps/${enc(appId)}/oauth`,
    /** 화면이 세션에 하는 일(말 보내기 · 문맥 붙이기 · 화면 상태) */
    widgetApi: (sessionId: string, toolUseId: string): string => `/api/sessions/${enc(sessionId)}/widgets/${enc(toolUseId)}`,
    /** 화면이 묻는 앱 서버의 목록(`tools` · `resources` · `templates`) */
    appListsApi: (appId: string, kind: "tools" | "resources" | "templates", sessionId?: string): string =>
        `/api/apps/${enc(appId)}/lists?kind=${kind}${sessionId === undefined ? "" : `&session=${enc(sessionId)}`}`,
    /** 화면이 올리는 파일 */
    widgetFilesApi: (sessionId: string, toolUseId: string): string => `/api/sessions/${enc(sessionId)}/widgets/${enc(toolUseId)}/files`,
    /** 세션의 파일(사람이 붙인 것과 화면이 올린 것) */
    sessionAttachmentsApi: (sessionId: string): string => `/api/sessions/${enc(sessionId)}/attachments`,
    /** 세션의 파일 하나를 내려받는 서명한 주소 */
    attachmentUrlApi: (sessionId: string, fileId: string): string => `/api/sessions/${enc(sessionId)}/attachments/${enc(fileId)}/url`,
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
    /** 채널 하나의 본문과 스레드, 본문에 말 남기기 */
    channelApi: (kind: "team" | "project", id: string): string => `/api/channels/${kind}/${enc(id)}`,
    channelJoinApi: (kind: "team" | "project", id: string): string => `/api/channels/${kind}/${enc(id)}/join`,
    /** 채널 스레드에 답하기. 번호는 스레드의 뿌리 메시지다 */
    threadMessagesApi: (messageId: string): string => `/api/threads/${enc(messageId)}/messages`,
    /** 템플릿 목록과 만들기(팀을 뽑거나 내용을 그대로) */
    templatesApi: (): string => "/api/templates",
    /** 템플릿 하나와 판의 내력, 새 판으로 저장 */
    templateApi: (id: string): string => `/api/templates/${enc(id)}`,
    /** 템플릿 두 판의 차이 */
    templateDiffApi: (id: string, from: number, to: number): string => `/api/templates/${enc(id)}/diff?from=${from}&to=${to}`,
    /** 넣기 전의 계획 */
    templatePlanApi: (id: string): string => `/api/templates/${enc(id)}/plan`,
    /** 넣을 조직과 사람(`GET`), 넣기(`POST`) */
    templateInjectApi: (id: string): string => `/api/templates/${enc(id)}/inject`,
    /** 팀이 도는 템플릿 */
    teamTemplateApi: (id: string): string => `/api/teams/${enc(id)}/template`,
    /** 팀이 도는 템플릿으로 프로젝트 열기 */
    teamTemplateProjectsApi: (id: string): string => `/api/teams/${enc(id)}/template/projects`,
};

/** 사이드바의 메뉴 한 줄. `exact` 면 주소가 같을 때만 켜지고, 아니면 그 아래 주소에서도 켜진다 */
export interface NavItem
{
    readonly label: string;
    readonly href: string;
    readonly icon: typeof Bot;
    readonly exact?: boolean;
}

/**
 * 사이드바의 메뉴. 서버와 클라이언트가 함께 읽는 순수 데이터다. 겹마다 메뉴가 있다(`@/lib/nav` 의 `layerOf`).
 *
 * - `roots`: 맨 위 겹(조직의 사이드바)의 루트 메뉴. 누르면 그 메뉴의 첫 화면으로 가고 사이드바가 그 메뉴의 2차 겹으로 바뀐다.
 *   그 아래에 팀 · 채널 · 다이렉트 메시지가 선다. 맨 위의 「새로 만들기」와 「대화 찾기…」는 사이드바가 따로 그린다.
 * - `agents` · `teams` · `apps` · `drive`: 들어간 겹의 메뉴. 팀 겹은 팀마다 팀 설정이, 드라이브 겹은 팀 · 프로젝트 공간이
 *   이 메뉴 아래에 더 선다(장부에서 읽은 목록이라 사이드바가 그린다).
 *
 * ⚠ 요소(`<Link>`)로 빚는 일은 클라이언트 모듈(`(app)/_components/SideNav.tsx`)이 한다. 아이콘은 컴포넌트 참조라
 *    서버에서 요소로 만들어 넘기면 직렬화되지 않는다.
 */
export const navigation = {
    roots: [
        { root: "agents", label: "에이전트", href: paths.agentsOverview(), icon: Bot },
        { root: "teams", label: "팀", href: paths.teams(), icon: Users },
        { root: "apps", label: "앱", href: paths.apps(), icon: Blocks },
        { root: "drive", label: "드라이브", href: paths.drive(), icon: Folder },
    ],
    agents: [
        { label: "개요", href: paths.agentsOverview(), icon: LayoutDashboard },
        { label: "만들기", href: paths.newAgent(), icon: Plus },
        { label: "에이전트", href: paths.agents(), icon: Bot },
        { label: "세션", href: paths.agentSessions(), icon: MessageSquare },
        { label: "배포", href: paths.deployments(), icon: Rocket },
        { label: "환경", href: paths.environments(), icon: Cpu },
    ],
    teams: [
        { label: "모든 팀", href: paths.teams(), icon: Users, exact: true },
        { label: "템플릿", href: paths.templates(), icon: Layers },
    ],
    apps: [
        { label: "설치한 앱", href: paths.apps(), icon: Blocks, exact: true },
        { label: "스토어", href: paths.store(), icon: LayoutGrid },
        { label: "개발자", href: paths.dev(), icon: Code },
        { label: "심사", href: paths.review(), icon: ShieldCheck },
    ],
    drive: [{ label: "공용", href: paths.drive(), icon: Folder, exact: true }],
} as const satisfies {
    readonly roots: ReadonlyArray<NavItem & { readonly root: "agents" | "teams" | "apps" | "drive" }>;
    readonly agents: ReadonlyArray<NavItem>;
    readonly teams: ReadonlyArray<NavItem>;
    readonly apps: ReadonlyArray<NavItem>;
    readonly drive: ReadonlyArray<NavItem>;
};

/** 세션 화면의 주소에서 세션 번호를 꺼낸다. 세션 화면이 아니면 `undefined` */
export const sessionIdOf = (pathname: string): string | undefined => /^\/sessions\/([^/]+)$/.exec(pathname)?.[1];
