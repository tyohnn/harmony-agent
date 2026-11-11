import type { ChannelScope, SpaceScope } from "@os-playground/agents";
import { Blocks, Bot, Code, Cpu, Database, ExternalLink, Folder, GitBranch, Layers, LayoutDashboard, Link, MessageSquare, Plus, Rocket, Share, Sparkles, SlidersHorizontal } from "@os-playground/ui/icons";

import { spaceParam } from "./drive";

/**
 * 라우트를 만드는 단 한 곳.
 *
 * ⚠ **절대 경로를 문자열로 박지 않는다.** 주소 형태가 바뀌는 날 전수 검사를 하게 되고, 하나를 빠뜨리면
 *    그 링크만 조용히 깨진다. 메뉴와 리다이렉트가 조립하는 고리가 모두 이 헬퍼를 지난다.
 */
const enc = encodeURIComponent;

/** 사용자 지정 · 앱 화면의 「내 항목 / 스토어」. 보기는 주소의 `?view=store` 에 두고, 없으면 내 항목이다 */
export type CustomizeView = "store";

const withView = (path: string, view: CustomizeView | undefined): string => (view === undefined ? path : `${path}?view=${view}`);

/** 로그인 뒤 돌아갈 곳. 이 창 안의 경로만 받고 아니면 처음으로 간다(열린 넘겨주기를 막는다) */
export const safeNext = (given: string | null | undefined): string =>
    given !== null && given !== undefined && given.startsWith("/") && !given.startsWith("//") && !given.includes("\\") && !given.startsWith("/login") ? given : "/sessions";

/**
 * 개발자 콘솔(`apps/console`)의 주소. 앱을 올리고 내고 심사하는 일은 콘솔로 옮겼다(7d). 빌드할 때 `NEXT_PUBLIC_CONSOLE_URL` 을 읽고
 * 비면 로컬 개발의 콘솔(3830)이다.
 */
const CONSOLE = (process.env.NEXT_PUBLIC_CONSOLE_URL ?? "") === "" ? "http://localhost:3830" : (process.env.NEXT_PUBLIC_CONSOLE_URL ?? "");

export const paths = {
    /** 개발자 콘솔. 사이드바의 「개발자 콘솔」이 간다 */
    console: (): string => CONSOLE,
    home: (): string => "/sessions",
    /** 로그인. 들어간 뒤 돌아갈 곳(`next`)은 이 창 안의 경로만 받는다(`safeNext`) */
    login: (next?: string): string => (next === undefined ? "/login" : `/login?next=${enc(next)}`),
    /** 온보딩. 들어왔지만 어느 조직의 구성원도 아닐 때 이름과 첫 조직을 받는다 */
    welcome: (): string => "/welcome",
    /** 온보딩이 이름을 미리 채우는 사람(이름 · 이메일) */
    mePersonApi: (): string => "/api/me/person",
    /** 어느 인증 어댑터인지와 로컬 어댑터의 시드 계정 */
    authApi: (): string => "/api/auth",
    loginApi: (): string => "/api/auth/login",
    logoutApi: (): string => "/api/auth/logout",
    /** 들어온 사람 · 지금 조직 · 속한 조직들 */
    meApi: (): string => "/api/me",
    /** 조직 바꾸기 */
    meOrgApi: (): string => "/api/me/org",
    /** 지금 조직의 구성원과 초대(12c) */
    members: (): string => "/members",
    browserLink: (): string => "/browser-link",
    browserLinksApi: (): string => "/api/browser-links",
    browserLinkApi: (id: string): string => `/api/browser-links/${enc(id)}`,
    /** 초대 링크를 연 자리. 셸 밖이고 로그인하지 않아도 열린다 */
    invite: (token: string): string => `/invite/${enc(token)}`,
    /** 조직 만들기 */
    orgsApi: (): string => "/api/orgs",
    orgMembersApi: (): string => "/api/org/members",
    orgMemberApi: (userId: string): string => `/api/org/members/${enc(userId)}`,
    orgInvitationsApi: (): string => "/api/org/invitations",
    orgInvitationApi: (id: string): string => `/api/org/invitations/${enc(id)}`,
    /** 초대 링크의 미리 보기 · 받기 · 링크에서 계정 만들기 */
    invitationApi: (token: string): string => `/api/invitations/${enc(token)}`,
    invitationAcceptApi: (token: string): string => `/api/invitations/${enc(token)}/accept`,
    invitationAccountApi: (token: string): string => `/api/invitations/${enc(token)}/account`,
    sessions: (): string => "/sessions",
    session: (id: string): string => `/sessions/${enc(id)}`,
    /** 공유한 앱 화면 하나(2026-11-10, 3a). 같은 조직의 사람만 연다 */
    sharedWidget: (id: string): string => `/shared/${enc(id)}`,
    /** 공개 링크로 여는 공유한 화면(3b). 셸 밖이고 로그인 없이 열린다 */
    publicWidget: (token: string): string => `/p/${enc(token)}`,
    projects: (): string => "/projects",
    project: (id: string): string => `/projects/${enc(id)}`,
    agents: (): string => "/agents",
    /** 에이전트 겹의 첫 화면 */
    agentsOverview: (): string => "/agents/overview",
    newAgent: (): string => "/agents/new",
    agent: (id: string): string => `/agents/${enc(id)}`,
    /** 팀 채널 */
    team: (id: string): string => `/teams/${enc(id)}`,
    /** 채널(팀 채널 · 프로젝트 채널). 메시지 번호를 주면 그 스레드 칸을 연 채로 연다 */
    channel: (channel: ChannelScope, threadId?: string): string =>
        `${channel.kind === "team" ? `/teams/${enc(channel.teamId)}` : `/projects/${enc(channel.projectId)}`}${threadId === undefined ? "" : `?thread=${enc(threadId)}`}`,
    /** 사용자 지정 › 팀 템플릿 목록 */
    templates: (): string => "/customize/templates",
    /** 팀 템플릿 하나(구성 · 팀원 · 일정 · 공간 틀 · 판 내력) */
    template: (id: string): string => `/customize/templates/${enc(id)}`,
    /** 템플릿을 조직에 넣는 마법사 */
    injectTemplate: (id: string): string => `/customize/templates/${enc(id)}/inject`,
    /** 앱 › 앱. 「내 항목」은 설치한 앱이고 `store` 면 「스토어」(옛 스토어의 앱 탭)다 */
    apps: (view?: CustomizeView): string => withView("/apps", view),
    /** 앱 하나(스토어에 게시된 앱의 상세). `skills` 를 주면 스킬 탭이 열린 채로 연다 */
    /** 스킬 탐색에서 들어가는 상세. 같은 앱 상세를 스킬의 모양(「← Skills」 · 「추가」 · 탭 셋)으로 연다 */
    /** 스토어에 게시된 독립 스킬의 상세 */
    storeStandalone: (id: string): string => `/customize/skills/store/${enc(id)}`,
    storeStandaloneApi: (id: string): string => `/api/store/skills/${enc(id)}`,
    storeStandaloneListApi: (): string => "/api/store/skills",
    skillPublishApi: (id: string): string => `/api/skills/${enc(id)}/publish`,
    skillListingsApi: (): string => "/api/skill-listings",
    skillListingApi: (id: string): string => `/api/skill-listings/${enc(id)}`,
    skillReviewApi: (): string => "/api/skill-listings/review",
    skillReviewDecisionApi: (id: string): string => `/api/skill-listings/review/${enc(id)}`,
    storeSkill: (slug: string): string => `/apps/${enc(slug)}?from=skills`,
    app: (slug: string, tab?: "skills"): string => `/apps/${enc(slug)}${tab === undefined ? "" : `?tab=${tab}`}`,
    /** 딥링크 「앱 열기」(ChatGPT 의 `?open_in_app`). 설치했으면 새 세션으로, 아니면 스토어로 간다 */
    openApp: (appId: string, prompt?: string): string => `/apps/open/${enc(appId)}${prompt === undefined ? "" : `?prompt=${enc(prompt)}`}`,
    /** 앱 › 기본 앱. 「항상 이 앱으로 열기」로 고른 앱을 모아 보고 지운다 */
    linkDefaults: (): string => "/apps/defaults",
    /** 「항상 이 앱으로 열기」를 모아 보고(`GET`) 지운다(`DELETE ?key=`) */
    linkDefaultsApi: (key?: string): string => `/api/drive/defaults${key === undefined ? "" : `?key=${enc(key)}`}`,
    /** 사용자 지정 › 스킬. 「내 항목」은 독립 스킬(판이 쌓인다)과 설치한 앱에 든 스킬이고 `store` 면 「스토어」(게시된 앱에 든 스킬)다 */
    skills: (view?: CustomizeView): string => withView("/customize/skills", view),
    skill: (id: string): string => `/customize/skills/${enc(id)}`,
    /** 사용자 지정 › 스킬 › 업로드(`.md` · `.zip` · `.skill` 파일로 스킬을 더한다) */
    skillUpload: (): string => "/customize/skills/upload",
    /** 사용자 지정 › 커넥터. 「내 항목」은 내 연결이고 `store` 면 「스토어」(옛 스토어의 커넥터 탭)다 */
    connectors: (view?: CustomizeView): string => withView("/customize/connectors", view),
    /** 커넥터 하나(스토어에서 고른 카탈로그 커넥터의 상세) */
    connector: (slug: string): string => `/customize/connectors/${enc(slug)}`,
    /** 사용자 지정 › 깃허브: 조직의 깃허브 앱 설치(2026-11-08) */
    github: (): string => "/customize/github",
    githubApi: (): string => "/api/github",
    githubInstallApi: (): string => "/api/github/install",
    githubRepositoriesApi: (): string => "/api/github/repositories",
    /** 조직의 받은편지함(앱의 알림 · 에이전트의 보고). 메뉴에는 아직 자리가 없다 */
    inbox: (): string => "/inbox",
    /** 조직 드라이브의 공용 공간 */
    drive: (): string => "/drive",
    /** 조직 드라이브의 공간 하나 */
    driveSpace: (space: SpaceScope): string =>
    {
        switch (space.kind)
        {
            case "org":
                return "/drive";
            case "team":
                return `/drive/teams/${enc(space.teamId)}`;
            case "project":
                return `/drive/projects/${enc(space.projectId)}`;
            case "agent":
                return `/drive/agents/${enc(space.instanceId)}`;
            case "dm":
                return paths.driveDm(space.instanceId);
        }
    },
    /** 들어온 사람과 그 배포의 DM 공간. 사람 번호는 주소에 싣지 않고 화면이 들어온 사람으로 채운다. 그래서 남의 DM 은 주소로 가리키지 못한다 */
    driveDm: (instanceId: string): string => `/drive/agents/${enc(instanceId)}/dm`,
    /** 조직의 공유한 화면 목록(5단계) */
    driveShares: (): string => "/drive/shares",
    /** 배포로 연 세션 모두 */
    agentSessions: (): string => "/agents/sessions",
    /** 모든 에이전트의 배포 */
    deployments: (): string => "/agents/deployments",
    /** 배포 하나의 화면 */
    deployment: (id: string): string => `/agents/deployments/${enc(id)}`,
    /** 메모리 저장소 목록과 저장소 하나 */
    memoryStores: (): string => "/agents/memory",
    memoryStore: (id: string): string => `/agents/memory/${enc(id)}`,
    /** 이 정의로 배포를 만드는 화면 */
    deploy: (agentId: string): string => `/agents/${enc(agentId)}/deploy`,
    /** 환경(Console 의 Environments): 목록 · 만들기 · 하나 · 고치기 */
    environments: (): string => "/agents/environments",
    /** 프리셋을 주면 그 프리셋을 복사한 양식으로 열린다 */
    newEnvironment: (preset?: string): string => (preset === undefined ? "/agents/environments/new" : `/agents/environments/new?preset=${encodeURIComponent(preset)}`),
    environment: (id: string): string => `/agents/environments/${enc(id)}`,
    /** 새 세션을 열고 목록을 읽는 창구 */
    sessionsApi: (project?: string): string => (project === undefined ? "/api/sessions" : `/api/sessions?project=${enc(project)}`),
    /** 세션 하나의 꼬리표(이름 · 보관 · 고정 · 지우기) */
    sessionApi: (id: string): string => `/api/sessions/${enc(id)}`,
    sessionThreadsApi: (id: string): string => `/api/sessions/${enc(id)}/threads`,
    sessionDoneApi: (id: string): string => `/api/sessions/${enc(id)}/done`,
    /** 세션의 사건이 흘러나오는 창구(SSE) */
    eventsApi: (id: string): string => `/api/sessions/${enc(id)}/events`,
    /** 승인의 답을 넘기는 창구 */
    permissionsApi: (id: string): string => `/api/sessions/${enc(id)}/permissions`,
    questionsApi: (id: string): string => `/api/sessions/${enc(id)}/questions`,
    /** 세션에 이어 말하는 창구 */
    messagesApi: (id: string): string => `/api/sessions/${enc(id)}/messages`,
    interruptApi: (id: string): string => `/api/sessions/${enc(id)}/interrupt`,
    /** 세션의 자리에 뜬 브라우저를 여는 창구(13b). 스트림 주소와 보기 열쇠를 받는다 */
    browserApi: (id: string): string => `/api/sessions/${enc(id)}/browser`,
    queueApi: (id: string, queueId: string): string => `/api/sessions/${enc(id)}/queue/${enc(queueId)}`,
    /** 백그라운드 작업 하나를 멈추는 창구 */
    taskStopApi: (id: string, taskId: string): string => `/api/sessions/${enc(id)}/tasks/${enc(taskId)}/stop`,
    filesApi: (id: string): string => `/api/sessions/${enc(id)}/files`,
    fileContentApi: (id: string, path: string): string => `/api/sessions/${enc(id)}/files/content?path=${enc(path)}`,
    fileRawApi: (id: string, path: string): string => `/api/sessions/${enc(id)}/files/raw?path=${enc(path)}`,
    /** 입력칸의 `@` 후보. 배포를 주면 그 배포와의 DM 에서 끄지 않은 앱만 싣는다(주지 않으면 하모니) */
    mentionsApi: (instanceId?: string): string => (instanceId === undefined || instanceId === "" ? "/api/mentions" : `/api/mentions?instance=${enc(instanceId)}`),
    /** 입력칸 「+」 메뉴의 커넥터 · 스킬(`GET`, 배포를 주지 않으면 하모니와의 DM)과 켜고 끄기(`PUT`) */
    togglesApi: (instanceId?: string): string => (instanceId === undefined || instanceId === "" ? "/api/me/toggles" : `/api/me/toggles?instance=${enc(instanceId)}`),
    projectsApi: (): string => "/api/projects",
    projectApi: (id: string): string => `/api/projects/${enc(id)}`,
    /** 이 인스턴스로 새 세션을 여는 주소 */
    sessionsAs: (instanceId: string): string => `/sessions?instance=${enc(instanceId)}`,
    agentsApi: (): string => "/api/agents",
    agentApi: (id: string): string => `/api/agents/${enc(id)}`,
    /** 에이전트를 보관한다 */
    agentArchiveApi: (id: string): string => `/api/agents/${enc(id)}/archive`,
    agentSessionsApi: (id: string): string => `/api/agents/${enc(id)}/sessions`,
    hireApi: (id: string): string => `/api/agents/${enc(id)}/instances`,
    instancesApi: (): string => "/api/instances",
    /** 배포로 연 세션의 쓰임새 수치(최근 `days` 일) */
    agentStatsApi: (days: number): string => `/api/agent-stats?days=${days}`,
    /** 메모리 저장소의 목록과 저장소 파일 하나 지우기 */
    memoryStoresApi: (): string => "/api/memory-stores",
    memoryStoreFileApi: (id: string, path: string): string => `/api/memory-stores/${enc(id)}/files?path=${enc(path)}`,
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
    instanceApi: (id: string): string => `/api/instances/${enc(id)}`,
    instanceRunsApi: (id: string): string => `/api/instances/${enc(id)}/runs`,
    /** 환경의 목록과 만들기, 하나와 고치기 · 지우기, 보관하기 */
    environmentsApi: (): string => "/api/environments",
    environmentApi: (id: string): string => `/api/environments/${enc(id)}`,
    environmentArchiveApi: (id: string): string => `/api/environments/${enc(id)}/archive`,
    /** 배포의 컴퓨터: 지금 환경과 뜬 설정(`GET`), 새 설정으로 다시 띄우기(`POST`) */
    deploymentComputerApi: (id: string): string => `/api/deployments/${enc(id)}/computer`,
    /** 설치한 앱의 목록과 설치 */
    appsApi: (): string => "/api/apps",
    /** 붙이기: 자리(`team:<번호>` · `project:<번호>` · `agent:<번호>`)에 붙은 것. 붙이고 뗄 때는 붙인 것(`app:<번호>` · `skill:<번호>`)을 함께 준다 */
    attachmentsApi: (target?: string, item?: string): string =>
        target === undefined ? "/api/attachments" : `/api/attachments?target=${enc(target)}${item === undefined ? "" : `&item=${enc(item)}`}`,
    skillsApi: (archived = false): string => (archived ? "/api/skills?archived=1" : "/api/skills"),
    skillApi: (id: string): string => `/api/skills/${enc(id)}`,
    skillVersionApi: (id: string, version: number): string => `/api/skills/${enc(id)}/versions/${version}`,
    /** 스킬 판의 파일 하나의 바이트. 글은 `text/plain` 으로 온다 */
    skillFileApi: (id: string, version: number, path: string): string => `/api/skills/${enc(id)}/versions/${version}/file?path=${enc(path)}`,
    /** 설치한 앱 하나와 지우기 */
    appApi: (appId: string): string => `/api/apps/${enc(appId)}`,
    /** 앱 서버의 화면 틀. 세션을 주면 그 세션을 읽는 열쇠를 함께 받고, 주지 않으면 드라이브에서 연 화면이라 부른 사람의 연결로 읽는다(`drive=1`) */
    appResourceApi: (appId: string, uri: string, sessionId: string | undefined): string =>
        `/api/apps/${enc(appId)}/resource?uri=${enc(uri)}${sessionId === undefined ? "&drive=1" : `&session=${enc(sessionId)}`}`,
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
    appAgentsApi: (appId: string, deploymentId?: string): string => `/api/apps/${enc(appId)}/agents${deploymentId === undefined ? "" : `?deployment=${enc(deploymentId)}`}`,
    /** 부른 사람의 개발자 프로필 */
    /** 내 커넥터(`GET`)와 등록하기(`POST`), 도메인 확인 · 다시 스캔 */
    /** 내 묶음(`GET`)과 ZIP 올리기(`POST`), 판 써 보기 · 검사 · 내기 */
    /** 제출 하나와 상태 옮기기 */
    /** 스토어의 앱 탭과 앱 하나(`GET`) · 설치하기(`POST`) */
    storeAppsApi: (): string => "/api/store/apps",
    /** 스토어 앱의 지금 판의 파일(스킬마다의 SKILL.md) */
    storeAppFilesApi: (slug: string): string => `/api/store/apps/${enc(slug)}/files`,
    /** 스토어 앱마다 사용 현황(도입률 · 활동 · 많이 사용됨) */
    storeSkillUsageApi: (): string => "/api/store/skill-usage",
    storeAppApi: (slug: string): string => `/api/store/apps/${enc(slug)}`,
    /** 스토어 앱의 로고. 판 번호를 붙여 새 판이 게시되면 다시 받는다 */
    storeAppLogoApi: (slug: string, versionId: string): string => `/api/store/apps/${enc(slug)}/logo?v=${enc(versionId)}`,
    /** 딥링크 「앱 열기」가 갈 곳 */
    appOpenApi: (appId: string, prompt?: string): string => `/api/apps/${enc(appId)}/open${prompt === undefined ? "" : `?prompt=${enc(prompt)}`}`,
    /** 받은편지함과 알림 하나(읽음으로 적기) */
    inboxApi: (): string => "/api/inbox",
    notificationApi: (id: string): string => `/api/inbox/${enc(id)}`,
    /** 앱의 OAuth 연결: 상태 읽기(`GET`) · 연결하기(`POST`, 인가 주소를 돌려준다) · 연결 끊기(`DELETE`) */
    appConnectionApi: (appId: string, holder?: string): string => `/api/apps/${enc(appId)}/oauth${holder === undefined ? "" : `?holder=${enc(holder)}`}`,
    /** 연결을 모아 본다. `me` 는 부른 사람, `team:<번호>` · `project:<번호>` 는 그 채널의 차례가 쓰는 연결이다 */
    connectionsApi: (target: string): string => `/api/connections?for=${enc(target)}`,
    /** 대화 안의 앱 화면이 보일 연결(그 세션의 차례가 싣는 연결과 맺는 자리) */
    sessionConnectionApi: (appId: string, sessionId: string): string => `/api/apps/${enc(appId)}/oauth?session=${enc(sessionId)}`,
    /** 화면이 세션에 하는 일(말 보내기 · 문맥 붙이기 · 화면 상태) */
    widgetApi: (sessionId: string, toolUseId: string): string => `/api/sessions/${enc(sessionId)}/widgets/${enc(toolUseId)}`,
    /** 화면이 묻는 앱 서버의 목록(`tools` · `resources` · `templates`). 세션이 없으면 드라이브에서 연 화면이다(`drive=1`) */
    appListsApi: (appId: string, kind: "tools" | "resources" | "templates", sessionId: string | undefined): string =>
        `/api/apps/${enc(appId)}/lists?kind=${kind}${sessionId === undefined ? "&drive=1" : `&session=${enc(sessionId)}`}`,
    /** 화면이 올리는 파일 */
    widgetFilesApi: (sessionId: string, toolUseId: string): string => `/api/sessions/${enc(sessionId)}/widgets/${enc(toolUseId)}/files`,
    /** 세션의 파일(사람이 붙인 것과 화면이 올린 것) */
    sessionAttachmentsApi: (sessionId: string): string => `/api/sessions/${enc(sessionId)}/attachments`,
    sessionCommentsApi: (sessionId: string): string => `/api/sessions/${enc(sessionId)}/comments`,
    commentThreadApi: (threadId: string): string => `/api/comments/${enc(threadId)}`,
    commentRepliesApi: (threadId: string): string => `/api/comments/${enc(threadId)}/replies`,
    commentApi: (threadId: string, commentId: string): string => `/api/comments/${enc(threadId)}/${enc(commentId)}`,
    widgetShareApi: (sessionId: string, toolUseId: string): string => `/api/sessions/${enc(sessionId)}/widgets/${enc(toolUseId)}/share`,
    shareApi: (id: string): string => `/api/shares/${enc(id)}`,
    sharesApi: (): string => "/api/shares",
    sharePublicApi: (id: string): string => `/api/shares/${enc(id)}/public`,
    publicShareApi: (token: string): string => `/api/public/shares/${enc(token)}`,
    /** 세션의 파일 하나를 내려받는 서명한 주소 */
    attachmentUrlApi: (sessionId: string, fileId: string): string => `/api/sessions/${enc(sessionId)}/attachments/${enc(fileId)}/url`,
    teamsApi: (): string => "/api/teams",
    teamApi: (id: string): string => `/api/teams/${enc(id)}`,
    teamMembersApi: (id: string): string => `/api/teams/${enc(id)}/members`,
    teamLeadApi: (id: string): string => `/api/teams/${enc(id)}/lead`,
    /** 프로젝트에 함께하는 팀 · 코디네이터 · 초대한 이 */
    projectStaffingApi: (id: string): string => `/api/projects/${enc(id)}/staffing`,
    projectInviteesApi: (id: string): string => `/api/projects/${enc(id)}/invitees`,
    projectCoordinatorApi: (id: string): string => `/api/projects/${enc(id)}/coordinator`,
    /** 공간 하나의 지금 파일 */
    driveApi: (space: SpaceScope): string => `/api/drive?space=${enc(spaceParam(space))}`,
    /** 파일 하나를 읽는 주소(경로를 주면)와 새 판을 쓰는 주소(주지 않으면) */
    driveFileApi: (space: SpaceScope, path?: string, version?: number): string =>
        `/api/drive/file?space=${enc(spaceParam(space))}${path === undefined ? "" : `&path=${enc(path)}`}${version === undefined ? "" : `&version=${version}`}`,
    driveHistoryApi: (space: SpaceScope, path: string): string => `/api/drive/history?space=${enc(spaceParam(space))}&path=${enc(path)}`,
    /** 링크 파일 하나를 연다(`POST`). 열 앱을 고르고 기억하거나, 기억을 지우고 다시 고른다 */
    driveOpenApi: (space: SpaceScope, path: string): string => `/api/drive/open?space=${enc(spaceParam(space))}&path=${enc(path)}`,
    /** 파일의 바이트. 받기(`GET`, 판을 주면 그 판)와 올리기(`POST`, 기준 판과 함께) */
    driveRawApi: (space: SpaceScope, path: string, version?: number, baseVersion?: number): string =>
        `/api/drive/raw?space=${enc(spaceParam(space))}&path=${enc(path)}${version === undefined ? "" : `&version=${version}`}${baseVersion === undefined ? "" : `&baseVersion=${baseVersion}`}`,
    /** 메모리 파일의 충돌 하나를 고른다(`POST`) */
    driveContestApi: (space: SpaceScope): string => `/api/drive/contest?space=${enc(spaceParam(space))}`,
    /** 파일 하나의 공유. 공유 화면 · 공유하기(`PUT`) · 거두기(`DELETE`, 공유의 번호를 주면) */
    driveSharesApi: (space: SpaceScope, path: string, share?: string): string =>
        `/api/drive/shares?space=${enc(spaceParam(space))}&path=${enc(path)}${share === undefined ? "" : `&share=${enc(share)}`}`,
    /** 채널 하나의 본문과 스레드, 본문에 말 남기기 */
    channelApi: (kind: "team" | "project", id: string): string => `/api/channels/${kind}/${enc(id)}`,
    channelJoinApi: (kind: "team" | "project", id: string): string => `/api/channels/${kind}/${enc(id)}/join`,
    channelPurposeApi: (kind: "team" | "project", id: string): string => `/api/channels/${kind}/${enc(id)}/purpose`,
    /** 채널의 켜기 설정(`GET`)과 켜고 끄기(`PUT { kind, id, on }`) */
    channelTogglesApi: (kind: "team" | "project", id: string): string => `/api/channels/${kind}/${enc(id)}/toggles`,
    channelPlanApi: (kind: "team" | "project", id: string): string => `/api/channels/${kind}/${enc(id)}/plan`,
    /** 채널 스레드에 답하기. 번호는 스레드의 뿌리 메시지다 */
    threadMessagesApi: (messageId: string): string => `/api/threads/${enc(messageId)}/messages`,
    threadDoneApi: (messageId: string): string => `/api/threads/${enc(messageId)}/done`,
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
 * - `agents` · `customize` · `apps` · `drive`: 들어간 겹의 메뉴. 드라이브 겹은 팀 · 프로젝트 공간이 이 메뉴 아래에 더 선다(장부에서 읽은 목록이라 사이드바가 그린다).
 *   팀은 루트가 아니다. 팀 채널은 맨 위 겹의 「팀」 묶음에만 선다.
 *
 * ⚠ 요소(`<Link>`)로 빚는 일은 클라이언트 모듈(`(app)/_components/SideNav.tsx`)이 한다. 아이콘은 컴포넌트 참조라
 *    서버에서 요소로 만들어 넘기면 직렬화되지 않는다.
 */
export const navigation = {
    roots: [
        { root: "agents", label: "에이전트", href: paths.agentsOverview(), icon: Bot },
        { root: "customize", label: "사용자 지정", href: paths.skills(), icon: SlidersHorizontal },
        { root: "apps", label: "앱", href: paths.apps(), icon: Blocks },
        { root: "drive", label: "드라이브", href: paths.drive(), icon: Folder },
    ],
    agents: [
        { label: "개요", href: paths.agentsOverview(), icon: LayoutDashboard },
        { label: "만들기", href: paths.newAgent(), icon: Plus },
        { label: "에이전트", href: paths.agents(), icon: Bot },
        { label: "세션", href: paths.agentSessions(), icon: MessageSquare }, // ux-writing: 실물 Console 의 에이전트 메뉴 이름(Sessions)을 따른다
        { label: "배포", href: paths.deployments(), icon: Rocket },
        { label: "환경", href: paths.environments(), icon: Cpu },
        { label: "메모리", href: paths.memoryStores(), icon: Database },
    ],
    customize: [
        { label: "스킬", href: paths.skills(), icon: Sparkles },
        { label: "커넥터", href: paths.connectors(), icon: Link },
        { label: "깃허브", href: paths.github(), icon: GitBranch },
        { label: "팀 템플릿", href: paths.templates(), icon: Layers },
    ],
    apps: [
        { label: "앱", href: paths.apps(), icon: Blocks, exact: true },
        { label: "기본 앱", href: paths.linkDefaults(), icon: ExternalLink },
        { label: "개발자 콘솔", href: paths.console(), icon: Code },
    ],
    drive: [{ label: "공용", href: paths.drive(), icon: Folder, exact: true }, { label: "공유한 화면", href: paths.driveShares(), icon: Share }],
} as const satisfies {
    readonly roots: ReadonlyArray<NavItem & { readonly root: "agents" | "customize" | "apps" | "drive" }>;
    readonly agents: ReadonlyArray<NavItem>;
    readonly customize: ReadonlyArray<NavItem>;
    readonly apps: ReadonlyArray<NavItem>;
    readonly drive: ReadonlyArray<NavItem>;
};

/** 세션 화면의 주소에서 세션 번호를 꺼낸다. 세션 화면이 아니면 `undefined` */
export const sessionIdOf = (pathname: string): string | undefined => /^\/sessions\/([^/]+)$/.exec(pathname)?.[1];
