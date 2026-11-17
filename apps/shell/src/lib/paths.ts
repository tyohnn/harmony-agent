import type { ChannelScope, SpaceScope } from "@os-playground/agents";
import { Blocks, Bot, Folder, GitBranch, Layers, Link, Share, SlidersHorizontal } from "@os-playground/ui/icons";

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

/** 스토어의 갈래(2026-11-16). 주소의 `?kind=` 이고 없으면 앱이다 */
export type StoreKind = "apps" | "connectors" | "skills";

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
    /** 개발자 콘솔의 제출 목록. 「앱」 제목 옆 `···` 의 「제출」이 간다 */
    consoleSubmissions: (): string => `${CONSOLE}/submissions`,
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
    /** 계정 메뉴의 「항상 허용한 것」(2026-11-11)과 그 창구 */
    permissions: (): string => "/permissions",
    permissionRulesApi: (): string => "/api/me/permission-rules",
    /** 초대 링크를 연 자리. 셸 밖이고 로그인하지 않아도 열린다 */
    invite: (token: string): string => `/invite/${enc(token)}`,
    /** 조직 만들기 */
    orgsApi: (): string => "/api/orgs",
    orgMembersApi: (): string => "/api/org/members",
    orgMemberApi: (userId: string): string => `/api/org/members/${enc(userId)}`,
    orgInvitationsApi: (): string => "/api/org/invitations",
    orgSharePolicyApi: (): string => "/api/org/share-policy",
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
    newAgent: (): string => "/agents/new",
    agent: (id: string): string => `/agents/${enc(id)}`,
    /** 팀 채널 */
    team: (id: string): string => `/teams/${enc(id)}`,
    /** 채널(팀 채널 · 프로젝트 채널). 메시지 번호를 주면 그 스레드 칸을 연 채로 연다 */
    channel: (channel: ChannelScope, threadId?: string): string =>
        `${channel.kind === "team" ? `/teams/${enc(channel.teamId)}` : `/projects/${enc(channel.projectId)}`}${threadId === undefined ? "" : `?thread=${enc(threadId)}`}`,
    /** 사용자 지정 › 팀 템플릿 목록 */
    templates: (): string => "/customize/templates",
    /** 팀 템플릿 하나(구성 · 팀원 · 일정 · 공간 템플릿 · 버전 내력) */
    template: (id: string): string => `/customize/templates/${enc(id)}`,
    /** 템플릿을 조직에 넣는 마법사 */
    injectTemplate: (id: string): string => `/customize/templates/${enc(id)}/inject`,
    /** 앱 › 앱. 「내 항목」은 설치한 앱 · 커넥터 · 조직 앱의 한 목록이고 `store` 면 「스토어」다 */
    apps: (view?: CustomizeView): string => withView("/apps", view),
    /** 앱 › 스토어의 한 갈래(2026-11-16). 앱 · 커넥터 · 스킬을 칩으로 가르고 `?kind=` 에 둔다. 앱이 처음이라 적지 않는다 */
    store: (kind?: StoreKind): string => (kind === undefined || kind === "apps" ? "/apps?view=store" : `/apps?view=store&kind=${kind}`),
    /** 「내 앱」 모두 보기(2026-11-17). 확인이 필요해요 · 켜짐 · 꺼짐과 심사 대기 · 내 연결. `?kind=` 는 갈래 칩이다 */
    myApps: (kind?: "connectors" | "skills"): string => (kind === undefined ? "/apps/mine" : `/apps/mine?kind=${kind}`),
    /** 조직 앱 하나(2026-11-16). 이름 · 스킬 · 커넥터 · 보관 */
    orgApp: (id: string): string => `/apps/org/${enc(id)}`,
    /** 앱 하나(스토어에 게시된 앱의 상세). `skills` 를 주면 스킬 탭이 열린 채로 연다 */
    /** 스킬 탐색에서 들어가는 상세. 같은 앱 상세를 스킬의 모양(「← Skills」 · 「추가」 · 탭 셋)으로 연다 */
    /** 스토어에 게시된 독립 스킬의 상세 */
    storeStandalone: (id: string): string => `/apps/skills/store/${enc(id)}`,
    storeSkillAddApi: (id: string): string => `/api/store/skills/${enc(id)}/add`,
    storeSkillFilesApi: (id: string): string => `/api/store/skills/${enc(id)}/files`,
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
    /** 사용자 지정 › 기본 앱(2026-11-17 에 앱에서 옮겼다). 「항상 이 앱으로 열기」로 선택한 앱을 모아 보고 삭제한다 */
    linkDefaults: (): string => "/customize/defaults",
    /** 「항상 이 앱으로 열기」를 모아 보고(`GET`) 삭제한다(`DELETE ?key=`) */
    linkDefaultsApi: (key?: string): string => `/api/drive/defaults${key === undefined ? "" : `?key=${enc(key)}`}`,
    /**
     * 스킬. 설치하는 단위가 앱 하나라(2026-11-16) 스킬의 목록은 따로 없다. 내 항목은 「앱」(조직 앱이 스킬을 담는다)이고 `store` 면 스토어의 스킬 갈래다.
     * 옛 주소(`/customize/skills`)는 `next.config.ts` 의 `redirects` 가 이리로 보낸다.
     */
    skills: (view?: CustomizeView): string => (view === "store" ? `/apps?view=store&kind=skills` : "/apps"),
    skill: (id: string): string => `/apps/skills/${enc(id)}`,
    /** 스킬 업로드(`.md` · `.zip` · `.skill` 파일로 스킬을 더한다). 조직 앱을 주면 그 앱에 더한다 */
    skillUpload: (appId?: string): string => (appId === undefined ? "/apps/skills/upload" : `/apps/skills/upload?app=${enc(appId)}`),
    /** 커넥터. 내 항목은 「내 앱」 모두 보기이고 `store` 면 스토어의 커넥터 갈래다. 연결은 앱마다의 상세 커넥터 줄에서 맺는다(2026-11-17) */
    connectors: (view?: CustomizeView): string => (view === "store" ? `/apps?view=store&kind=connectors` : "/apps/mine"),
    /** 스킬의 심사 대기(2026-11-17). 「앱」 제목 옆 `···` 에서 간다 */
    skillReview: (): string => "/apps/review",
    /** 설치한 앱 하나(2026-11-17). 스토어 · 커넥터 카탈로그 · 조직 앱의 상세가 없는 앱(붙여 넣은 매니페스트)과 그 밖의 설치한 앱의 연결 · 권한 */
    installedApp: (id: string): string => `/apps/installed/${enc(id)}`,
    /** 커넥터 하나(스토어에서 선택한 카탈로그 커넥터의 상세) */
    connector: (slug: string): string => `/apps/connectors/${enc(slug)}`,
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
    /** 배포 하나의 화면 */
    deployment: (id: string): string => `/agents/deployments/${enc(id)}`,
    /** 이 정의로 배포를 만드는 화면 */
    deploy: (agentId: string): string => `/agents/${enc(agentId)}/deploy`,
    /** 새 세션을 열고 목록을 읽는 창구 */
    sessionsApi: (project?: string): string => (project === undefined ? "/api/sessions" : `/api/sessions?project=${enc(project)}`),
    /** 세션 하나의 꼬리표(이름 · 보관 · 고정 · 삭제) */
    sessionApi: (id: string): string => `/api/sessions/${enc(id)}`,
    sessionThreadsApi: (id: string): string => `/api/sessions/${enc(id)}/threads`,
    sessionDoneApi: (id: string): string => `/api/sessions/${enc(id)}/done`,
    /** 세션의 이벤트가 흘러나오는 창구(SSE) */
    eventsApi: (id: string): string => `/api/sessions/${enc(id)}/events`,
    /** 승인의 답을 넘기는 창구 */
    permissionsApi: (id: string): string => `/api/sessions/${enc(id)}/permissions`,
    questionsApi: (id: string): string => `/api/sessions/${enc(id)}/questions`,
    /** 세션에 이어 말하는 창구 */
    messagesApi: (id: string): string => `/api/sessions/${enc(id)}/messages`,
    interruptApi: (id: string): string => `/api/sessions/${enc(id)}/interrupt`,
    /** 세션의 자리에 뜬 브라우저를 여는 창구(13b). 스트림 주소와 보기 키를 받는다 */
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
    /** 배포로 연 세션의 사용량 수치(최근 `days` 일) */
    agentStatsApi: (days: number): string => `/api/agent-stats?days=${days}`,
    /** 배포를 지금 실행한다 */
    runDeploymentApi: (id: string): string => `/api/deployments/${enc(id)}/run`,
    /** 배포 하나. 웹훅이 이을 곳을 바꾼다 */
    deploymentApi: (id: string): string => `/api/deployments/${enc(id)}`,
    /** 배포의 상태 바꾸기(일시 중지 · 다시 시작 · 보관) */
    deploymentStatusApi: (id: string, action: "pause" | "unpause" | "archive"): string => `/api/deployments/${enc(id)}/${action}`,
    deploymentRunsApi: (id: string): string => `/api/deployments/${enc(id)}/runs`,
    deploymentSecretApi: (id: string): string => `/api/deployments/${enc(id)}/secret`,
    /** 배포를 실행하는 들어오는 웹훅의 주소(앞에 서버의 origin 을 붙인다) */
    deploymentHooksApi: (id: string): string => `/api/deployments/${enc(id)}/hooks`,
    /** 배포를 실행하는 앱 이벤트: 설치한 앱마다 보내는 이벤트와 이 배포의 구독 */
    deploymentAppEventsApi: (id: string): string => `/api/deployments/${enc(id)}/app-events`,
    /** 앱 하나의 구독(`PUT` 으로 구독하거나 바꾸고 `DELETE` 로 끊는다) */
    deploymentAppEventApi: (id: string, appId: string): string => `/api/deployments/${enc(id)}/app-events/${enc(appId)}`,
    instanceMemoryApi: (id: string): string => `/api/instances/${enc(id)}/memory`,
    instanceApi: (id: string): string => `/api/instances/${enc(id)}`,
    instanceRunsApi: (id: string): string => `/api/instances/${enc(id)}/runs`,
    /** 배포의 실행 기록이 바뀌었다는 신호(SSE). 화면이 그린 지문을 `since` 로 싣는다 */
    instanceRunsChangesApi: (id: string, since: string): string => `/api/instances/${enc(id)}/runs/changes?since=${enc(since)}`,
    /** 환경의 목록과 만들기, 하나와 고치기 · 삭제, 보관하기 */
    environmentsApi: (): string => "/api/environments",
    environmentApi: (id: string): string => `/api/environments/${enc(id)}`,
    environmentArchiveApi: (id: string): string => `/api/environments/${enc(id)}/archive`,
    /** 배포의 컴퓨터: 지금 환경과 실행된 설정(`GET`), 새 설정으로 재시작(`POST`) */
    deploymentComputerApi: (id: string): string => `/api/deployments/${enc(id)}/computer`,
    /** 설치한 앱의 목록과 설치 */
    appsApi: (): string => "/api/apps",
    /** 조직 앱의 목록(`GET`) · 만들기(`POST { name }`) */
    orgAppsApi: (): string => "/api/org-apps",
    /** 조직 앱 하나(`GET`) · 보관(`DELETE`) */
    orgAppApi: (id: string): string => `/api/org-apps/${enc(id)}`,
    /** 조직 앱에 커넥터 잇기(`POST { connector, values? }`) */
    orgAppConnectorApi: (id: string): string => `/api/org-apps/${enc(id)}/connector`,
    /** 조직의 모든 설치한 앱의 도구 권한 정책 */
    toolPermissionsApi: (): string => "/api/tool-permissions",
    skillsApi: (archived = false): string => (archived ? "/api/skills?archived=1" : "/api/skills"),
    skillApi: (id: string): string => `/api/skills/${enc(id)}`,
    skillVersionApi: (id: string, version: number): string => `/api/skills/${enc(id)}/versions/${version}`,
    /** 스킬 버전의 파일 하나의 바이트. 글은 `text/plain` 으로 온다 */
    skillFileApi: (id: string, version: number, path: string): string => `/api/skills/${enc(id)}/versions/${version}/file?path=${enc(path)}`,
    /** 설치한 앱 하나와 삭제 */
    appApi: (appId: string): string => `/api/apps/${enc(appId)}`,
    /** 앱 서버의 화면 프레임. 세션을 주면 그 세션을 읽는 키를 함께 받고, 주지 않으면 드라이브에서 연 화면이라 호출한 사람의 연결로 읽는다(`drive=1`) */
    appResourceApi: (appId: string, uri: string, sessionId: string | undefined): string =>
        `/api/apps/${enc(appId)}/resource?uri=${enc(uri)}${sessionId === undefined ? "&drive=1" : `&session=${enc(sessionId)}`}`,
    /** 화면이 호출한 도구를 그 앱 서버로 넘기는 창구 */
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
    /** 커넥터의 도구 권한(`GET` · `PUT`) */
    appToolPermissionsApi: (appId: string): string => `/api/apps/${enc(appId)}/tool-permissions`,
    appAgentsApi: (appId: string, deploymentId?: string): string => `/api/apps/${enc(appId)}/agents${deploymentId === undefined ? "" : `?deployment=${enc(deploymentId)}`}`,
    /** 호출한 사람의 개발자 프로필 */
    /** 내 커넥터(`GET`)와 등록하기(`POST`), 도메인 확인 · 다시 스캔 */
    /** 내 묶음(`GET`)과 ZIP 업로드(`POST`), 버전 써 보기 · 검사 · 내기 */
    /** 제출 하나와 상태 옮기기 */
    /** 스토어의 앱 탭과 앱 하나(`GET`) · 설치하기(`POST`) */
    storeAppsApi: (): string => "/api/store/apps",
    /** 스토어 앱의 지금 버전의 파일(스킬마다의 SKILL.md) */
    storeAppFilesApi: (slug: string): string => `/api/store/apps/${enc(slug)}/files`,
    /** 스토어 앱마다 사용 현황(도입률 · 활동 · 많이 사용됨) */
    storeSkillUsageApi: (): string => "/api/store/skill-usage",
    storeAppApi: (slug: string): string => `/api/store/apps/${enc(slug)}`,
    /** 스토어 앱의 로고. 버전 번호를 붙여 새 버전이 게시되면 다시 받는다 */
    storeAppLogoApi: (slug: string, versionId: string): string => `/api/store/apps/${enc(slug)}/logo?v=${enc(versionId)}`,
    /** 딥링크 「앱 열기」가 갈 곳 */
    appOpenApi: (appId: string, prompt?: string): string => `/api/apps/${enc(appId)}/open${prompt === undefined ? "" : `?prompt=${enc(prompt)}`}`,
    /** 받은편지함과 알림 하나(읽음으로 적기) */
    inboxApi: (): string => "/api/inbox",
    /** 셸 둘레(배지 · 사이드바 · 받은편지함)가 바뀌었다는 신호(SSE). `since` 는 화면이 그린 값의 지문이고, 그와 다를 때만 알린다 */
    changesApi: (since: string): string => `/api/changes?since=${enc(since)}`,
    notificationApi: (id: string): string => `/api/inbox/${enc(id)}`,
    /** 앱의 OAuth 연결: 상태 읽기(`GET`) · 연결하기(`POST`, 인가 주소를 돌려준다) · 연결 끊기(`DELETE`) */
    appConnectionApi: (appId: string, holder?: string): string => `/api/apps/${enc(appId)}/oauth${holder === undefined ? "" : `?holder=${enc(holder)}`}`,
    /** 연결을 모아 본다. `me` 는 호출한 사람, `team:<번호>` · `project:<번호>` 는 그 채널의 턴이 쓰는 연결이다 */
    connectionsApi: (target: string): string => `/api/connections?for=${enc(target)}`,
    /** 대화 안의 앱 화면이 보일 연결(그 세션의 턴이 싣는 연결과 맺는 자리) */
    sessionConnectionApi: (appId: string, sessionId: string): string => `/api/apps/${enc(appId)}/oauth?session=${enc(sessionId)}`,
    /** 화면이 세션에 하는 일(말 보내기 · 문맥 붙이기 · 화면 상태) */
    widgetApi: (sessionId: string, toolUseId: string): string => `/api/sessions/${enc(sessionId)}/widgets/${enc(toolUseId)}`,
    /** 앱 서버의 도구 목록을 조직의 연결로 다시 읽는다(「내 앱」 줄의 「도구 목록 새로고침」, 2026-11-17) */
    appToolListApi: (appId: string): string => `/api/apps/${enc(appId)}/lists?kind=tools`,
    /** 화면이 묻는 앱 서버의 목록(`tools` · `resources` · `templates`). 세션이 없으면 드라이브에서 연 화면이다(`drive=1`) */
    appListsApi: (appId: string, kind: "tools" | "resources" | "templates", sessionId: string | undefined): string =>
        `/api/apps/${enc(appId)}/lists?kind=${kind}${sessionId === undefined ? "&drive=1" : `&session=${enc(sessionId)}`}`,
    /** 화면이 올리는 파일 */
    widgetFilesApi: (sessionId: string, toolUseId: string): string => `/api/sessions/${enc(sessionId)}/widgets/${enc(toolUseId)}/files`,
    /** 세션의 파일(사람이 붙인 것과 화면이 업로드한 것) */
    sessionAttachmentsApi: (sessionId: string): string => `/api/sessions/${enc(sessionId)}/attachments`,
    sessionCommentsApi: (sessionId: string): string => `/api/sessions/${enc(sessionId)}/comments`,
    sessionCommentsVersionApi: (sessionId: string): string => `/api/sessions/${enc(sessionId)}/comments/version`,
    /** 그 세션의 화면 댓글이 바뀌었다는 신호(SSE). `since` 는 화면이 그린 스레드 줄의 버전이고, 그와 다를 때만 알린다 */
    sessionCommentChangesApi: (sessionId: string, since: string): string => `/api/sessions/${enc(sessionId)}/comments/changes?since=${enc(since)}`,
    commentThreadApi: (threadId: string): string => `/api/comments/${enc(threadId)}`,
    commentRepliesApi: (threadId: string): string => `/api/comments/${enc(threadId)}/replies`,
    commentApi: (threadId: string, commentId: string): string => `/api/comments/${enc(threadId)}/${enc(commentId)}`,
    widgetShareApi: (sessionId: string, toolUseId: string): string => `/api/sessions/${enc(sessionId)}/widgets/${enc(toolUseId)}/share`,
    shareApi: (id: string): string => `/api/shares/${enc(id)}`,
    sharesApi: (): string => "/api/shares",
    sharePublicApi: (id: string): string => `/api/shares/${enc(id)}/public`,
    publicShareApi: (token: string): string => `/api/public/shares/${enc(token)}`,
    /** 세션의 파일 하나를 다운로드하는 서명한 주소 */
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
    /** 파일 하나를 읽는 주소(경로를 주면)와 새 버전을 쓰는 주소(주지 않으면) */
    driveFileApi: (space: SpaceScope, path?: string, version?: number): string =>
        `/api/drive/file?space=${enc(spaceParam(space))}${path === undefined ? "" : `&path=${enc(path)}`}${version === undefined ? "" : `&version=${version}`}`,
    driveHistoryApi: (space: SpaceScope, path: string): string => `/api/drive/history?space=${enc(spaceParam(space))}&path=${enc(path)}`,
    /** 링크 파일 하나를 연다(`POST`). 열 앱을 선택하고 기억하거나, 기억을 삭제하고 다시 선택한다 */
    driveOpenApi: (space: SpaceScope, path: string): string => `/api/drive/open?space=${enc(spaceParam(space))}&path=${enc(path)}`,
    /** 파일의 바이트. 받기(`GET`, 버전을 주면 그 버전)와 업로드(`POST`, 기준 버전과 함께) */
    driveRawApi: (space: SpaceScope, path: string, version?: number, baseVersion?: number): string =>
        `/api/drive/raw?space=${enc(spaceParam(space))}&path=${enc(path)}${version === undefined ? "" : `&version=${version}`}${baseVersion === undefined ? "" : `&baseVersion=${baseVersion}`}`,
    /** 메모리 파일의 충돌 하나를 선택한다(`POST`) */
    driveContestApi: (space: SpaceScope): string => `/api/drive/contest?space=${enc(spaceParam(space))}`,
    /** 파일 하나의 공유. 공유 화면 · 공유하기(`PUT`) · 거두기(`DELETE`, 공유의 번호를 주면) */
    driveSharesApi: (space: SpaceScope, path: string, share?: string): string =>
        `/api/drive/shares?space=${enc(spaceParam(space))}&path=${enc(path)}${share === undefined ? "" : `&share=${enc(share)}`}`,
    /** 채널 하나의 본문과 스레드, 본문에 말 남기기 */
    channelApi: (kind: "team" | "project", id: string): string => `/api/channels/${kind}/${enc(id)}`,
    channelJoinApi: (kind: "team" | "project", id: string): string => `/api/channels/${kind}/${enc(id)}/join`,
    /** 채널이 바뀌었다는 신호(SSE). `since` 는 화면이 그린 값의 지문이고, 그와 다를 때만 알린다 */
    channelChangesApi: (kind: "team" | "project", id: string, since: string): string => `/api/channels/${kind}/${enc(id)}/changes?since=${enc(since)}`,
    channelPurposeApi: (kind: "team" | "project", id: string): string => `/api/channels/${kind}/${enc(id)}/purpose`,
    /** 채널의 켜기 설정(`GET`)과 켜고 끄기(`PUT { kind, id, on }`) */
    channelTogglesApi: (kind: "team" | "project", id: string): string => `/api/channels/${kind}/${enc(id)}/toggles`,
    channelPlanApi: (kind: "team" | "project", id: string): string => `/api/channels/${kind}/${enc(id)}/plan`,
    /** 채널 스레드에 답하기. 번호는 스레드의 뿌리 메시지다 */
    threadMessagesApi: (messageId: string): string => `/api/threads/${enc(messageId)}/messages`,
    threadDoneApi: (messageId: string): string => `/api/threads/${enc(messageId)}/done`,
    /** 템플릿 목록과 만들기(팀을 뽑거나 내용을 그대로) */
    templatesApi: (): string => "/api/templates",
    /** 템플릿 하나와 버전의 내력, 새 버전으로 저장 */
    templateApi: (id: string): string => `/api/templates/${enc(id)}`,
    /** 템플릿 두 버전의 차이 */
    templateDiffApi: (id: string, from: number, to: number): string => `/api/templates/${enc(id)}/diff?from=${from}&to=${to}`,
    /** 넣기 전의 계획 */
    templatePlanApi: (id: string): string => `/api/templates/${enc(id)}/plan`,
    /** 넣을 조직과 사람(`GET`), 넣기(`POST`) */
    templateInjectApi: (id: string): string => `/api/templates/${enc(id)}/inject`,
    /** 팀이 실행되는 템플릿 */
    teamTemplateApi: (id: string): string => `/api/teams/${enc(id)}/template`,
    /** 팀이 실행되는 템플릿으로 프로젝트 열기 */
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
 *   그 아래에 팀 · 채널 · 다이렉트 메시지가 선다. 맨 위의 「새로 만들기」와 「세션 찾기…」는 사이드바가 따로 그린다.
 * - `customize` · `drive`: 들어간 겹의 메뉴(사용자 지정은 탭으로 선다). 스킬 · 커넥터는 「앱」 한 곳으로 옮겼다(2026-11-16). 에이전트 · 앱은 메뉴 없이 한 화면이고, 기본 앱은 사용자 지정 겹에 선다(2026-11-17). 드라이브 겹은 팀 · 프로젝트 공간이 이 메뉴 아래에 더 선다(DB 에서 읽은 목록이라 사이드바가 그린다).
 *   팀은 루트가 아니다. 팀 채널은 맨 위 겹의 「팀」 패키지에만 선다.
 *
 * ⚠ 요소(`<Link>`)로 빚는 일은 클라이언트 모듈(`(app)/_components/SideNav.tsx`)이 한다. 아이콘은 컴포넌트 참조라
 *    서버에서 요소로 만들어 넘기면 직렬화되지 않는다.
 */
export const navigation = {
    roots: [
        { root: "agents", label: "에이전트", href: paths.agents(), icon: Bot },
        { root: "drive", label: "드라이브", href: paths.drive(), icon: Folder },
        { root: "apps", label: "앱", href: paths.apps(), icon: Blocks },
        { root: "customize", label: "사용자 지정", href: paths.github(), icon: SlidersHorizontal },
    ],
    customize: [
        { label: "깃허브", href: paths.github(), icon: GitBranch },
        { label: "팀 템플릿", href: paths.templates(), icon: Layers },
        { label: "기본 앱", href: paths.linkDefaults(), icon: Link },
    ],
    drive: [{ label: "공용", href: paths.drive(), icon: Folder, exact: true }, { label: "공유한 화면", href: paths.driveShares(), icon: Share }],
} as const satisfies {
    readonly roots: ReadonlyArray<NavItem & { readonly root: "agents" | "customize" | "apps" | "drive" }>;
    readonly customize: ReadonlyArray<NavItem>;
    readonly drive: ReadonlyArray<NavItem>;
};

/** 세션 화면의 주소에서 세션 번호를 꺼낸다. 세션 화면이 아니면 `undefined` */
export const sessionIdOf = (pathname: string): string | undefined => /^\/sessions\/([^/]+)$/.exec(pathname)?.[1];
