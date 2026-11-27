import type { MemoryCapture } from "./memory-capture";
import type { BrowserCommand, BrowserHostGrant, BrowserLink } from "./store-browser";
import type { StoredPermissionRule } from "./store-permission-rules";
import type { StoredToggle } from "./store-toggles";
import type { QueuedByte } from "./store-byte-sweep";
import type { AppBundle, AppCall, AppCredential, AppGrant, AppInstallation, AppListing, LinkPreference, ToolPermission, AppSubmission, AppVersion, AppWake, Connector, ConnectorConnection, ConnectorScan, EvalCase, EvalRun, Publisher, ReviewDraft, ReviewEvent } from "@os-playground/apps";
import type { RecordingEntry } from "@os-playground/session";

import type { ChannelMessage, ThreadClosure } from "./channel";
import type { Computer } from "./computer";
import type { Agent, AgentVersion } from "./definition";
import type { AgentListing, AgentListingVersion } from "./agent-listing";
import type { MarketListingVersion } from "./agent-market";
import type { StoredMarketListing } from "./memory-agent-market";
import type { DriveFile, DriveSpace, FileVersion } from "./drive";
import type { FileShare } from "./drive-share";
import type { DriveDownload } from "./store-drive-downloads";
import type { TurnShelf } from "./memory-system-turns";
import type { TranscriptEntry } from "./store-transcripts";
import type { Environment } from "./environment";
import type { GithubInstallation } from "./github-installation";
import type { LocalAccount } from "./identity";
import type { Notification } from "./inbox";
import type { Memory, MemoryStore, MemoryVersion } from "./memory";
import type { Invitation } from "./organization";
import type { Task } from "./task";
import type { TenantEvent } from "./tenant-log";
import type { ProjectTrigger } from "./project-trigger";
import type { Workflow, WorkflowAppSubscription, WorkflowRun, WorkflowStep, WorkflowVersion } from "./workflow-record";
import type { WorkflowWait } from "./workflow-wait";
import type { SessionWake } from "./session-wake";
import type { OrgSkill, SkillVersion } from "./skill";
import type { AgentInstance, Project, SessionRecord, Tenant } from "./store";
import type { Actor, Invitee, Member } from "./roster";
import type { StoredEnvironmentSecrets } from "./environment-secrets";
import type { StoredSkillAdd } from "./memory-skill-listings";
import type { StoredSkillCall } from "./memory-skill-usage";
import type { SkillListing } from "./store-skill-listings";
import type { StoredWidgetThread } from "./memory-widget-comments";
import type { StoredSharePolicy, StoredWidgetShare } from "./memory-widget-shares";

/**
 * 메모리 DB 의 상태. 계약 테스트의 기준이자 커널 테스트의 DB 다.
 *
 * ⚠ 밖으로 내주는 값은 늘 새 객체다. 받은 쪽이 고쳐도 DB 가 바뀌지 않는다.
 * ⚠ 파일 DB 는 이 DB 에 갈고리(`LedgerHooks`)를 걸어 만든다. 바뀔 때마다 상태 전체를 저장하고, 이벤트만 따로 덧붙여 둔다.
 *    그래서 상태는 JSON 으로 그대로 옮길 수 있는 모양(객체와 배열)이다.
 * ⚠ **표가 늘면 칸을 더하고 옛 칸은 고치지 않는다.** 옛 `ledger.json` 에 없는 표는 파일 DB 가 빈 표로 채운다. 그래서 프로젝트의
 *    초대한 이는 프로젝트 행에 넣지 않고 따로 둔다(`invitees`). 걷은 팀의 표(`teams` · `projectTeams`, 2026-11-20)는 옛 `ledger.json` 에 남아도 읽지 않는다. 다만 코디네이터 에이전트가 없는 옛 프로젝트 행은
 *    채워 넣지 않는다. 파일 DB 가 읽을 때 던진다(`docs/decisions/2026-11-06-프로젝트의-코디네이터는-에이전트만-맡는다.md`).
 */
export type StoredProject = Omit<Project, "invitees">;

/** DB 에 둔 기억과 버전. 12b 전에 적은 줄은 범위가 없고 조직 공개로 읽는다 */
export type StoredMemory = Omit<Memory, "scope"> & { readonly scope?: string };

export type StoredMemoryVersion = Omit<MemoryVersion, "scope"> & { readonly scope?: string };

/** DB 에 둔 공유 한 줄. 경로와 두 공간의 범위는 읽을 때 지금 파일과 공간에서 채운다 */
export type StoredDriveShare = Omit<FileShare, "owner" | "path" | "target"> & { readonly tenantId: string };

export interface LedgerState
{
    tenants: Record<string, Tenant>;
    sessions: Record<string, SessionRecord>;
    projects: Record<string, StoredProject>;
    agents: Record<string, Agent>;
    versions: Record<string, Array<AgentVersion>>;
    /** 번호마다 고용한 에이전트. 2026-11-18 전의 파일 DB 는 이 표를 `instances` 로 적었고, 파일 DB 가 읽을 때 옮긴다 */
    agentInstances: Record<string, AgentInstance>;
    /** 번호마다 에이전트의 게시본과, 게시본 번호마다 쌓인 버전(2026-11-23). 이 칸이 생기기 전의 파일 DB 는 빈 표로 읽는다 */
    agentListings: Record<string, AgentListing>;
    agentListingVersions: Record<string, Array<AgentListingVersion>>;
    /** 번호마다 마켓 게시본과, 게시본 번호마다 쌓인 버전(2026-11-23). 전역 표라 조직으로 나누지 않는다. 이 칸이 생기기 전의 파일 DB 는 빈 표로 읽는다 */
    marketListings: Record<string, StoredMarketListing>;
    marketVersions: Record<string, Array<MarketListingVersion>>;
    memoryStores: Record<string, MemoryStore>;
    /** 저장소마다 기억. 키는 조직 공개면 경로, 다른 범위면 `범위\u0000경로`다(`memoryKey`). 12b 전의 줄에는 범위가 없다 */
    memories: Record<string, Record<string, StoredMemory>>;
    memoryLog: Record<string, Array<StoredMemoryVersion>>;
    /** 테넌트마다 사람 번호로 */
    members: Record<string, Record<string, Member>>;
    /** 프로젝트마다 따로 초대한 이 */
    invitees: Record<string, Array<Invitee>>;
    spaces: Record<string, DriveSpace>;
    /** 공간마다 경로로. 지금 파일만 둔다 */
    driveFiles: Record<string, Record<string, DriveFile>>;
    /** 공간마다 쌓인 버전 */
    driveLog: Record<string, Array<FileVersion>>;
    /** 번호마다 드라이브 파일의 공유. 삭제한 파일의 공유는 함께 삭제한다 */
    driveShares: Record<string, StoredDriveShare>;
    /** 번호마다 프로젝트의 트리거(2026-11-18) */
    projectTriggers: Record<string, ProjectTrigger>;
    /** 트리거 번호마다 들어오는 웹훅의 비밀 */
    triggerSecrets: Record<string, { readonly tenantId: string; readonly secret: string }>;
    /** 트리거의 실행 한 줄. 잡은 차례대로 쌓는다 */
    triggerRuns: Array<{ readonly tenantId: string; readonly triggerId: string; readonly key: string; readonly at: string }>;
    /** 번호마다 프로젝트의 워크플로와, 워크플로 번호마다 쌓인 버전(2026-11-26). 이 칸이 생기기 전의 파일 DB 는 빈 표로 읽는다 */
    workflows: Record<string, Workflow>;
    workflowVersions: Record<string, Array<WorkflowVersion>>;
    /** 번호마다 워크플로의 실행과, 실행 번호마다 자리 차례의 단계 */
    workflowRuns: Record<string, WorkflowRun>;
    workflowSteps: Record<string, Array<WorkflowStep>>;
    /** 실행 번호마다 자리 차례의 기다림(승인 · 신호). 이 칸이 생기기 전의 파일 DB 는 빈 표로 읽는다 */
    workflowWaits: Record<string, Array<WorkflowWait>>;
    /** 워크플로 번호마다 웹훅 비밀(2026-11-27). 이 칸이 생기기 전의 파일 DB 는 빈 표로 읽는다 */
    workflowHooks: Record<string, { readonly tenantId: string; readonly secret: string; readonly updatedAt: string }>;
    /** 번호마다 워크플로의 앱 이벤트 구독과 그 비밀(2026-11-27). 이 칸이 생기기 전의 파일 DB 는 빈 표로 읽는다 */
    workflowAppSubscriptions: Record<string, { readonly subscription: WorkflowAppSubscription; readonly secret: string }>;
    /** 채널 본문의 메시지. 남긴 차례대로 쌓는다(10b) */
    channelMessages: Array<ChannelMessage>;
    /** `<테넌트>/<뿌리 메시지>` 마다 끝난 스레드의 기록(10c-5) */
    threadClosures: Record<string, ThreadClosure>;
    /** `<테넌트>/<사람>/<앱>` 마다 앱의 동의(9단계, 사람마다는 2026-11-18). 그 전의 `<테넌트>/<앱>` 줄은 파일 DB 가 열 때 걷는다 */
    appGrants: Record<string, AppGrant>;
    /** 앱이 한 일. 덧붙인 차례대로 쌓는다 */
    appCalls: Array<AppCall>;
    /** 알림 번호마다 받은편지함의 알림 */
    notifications: Record<string, Notification>;
    /** 사람마다의 읽음(2026-11-09). 알림 번호 → 사람 번호 → 읽은 때. 조직의 알림만 가리킨다 */
    notificationReads: Record<string, Record<string, string>>;
    /** 번호마다 앱이 청한 재실행 */
    appWakes: Record<string, AppWake>;
    /** 번호마다 프로젝트 보드의 작업(2026-11-20). 앞선 작업은 작업의 `needs` 에 번호 차례로 둔다 */
    tasks: Record<string, Task>;
    /** 번호마다 세션을 잇는 예약(2026-11-06) */
    sessionWakes: Record<string, SessionWake>;

    /** `<테넌트>/<앱>` 마다 앱의 자격 증명(7b-2). 토큰은 봉인한 글로만 둔다 */
    appCredentials: Record<string, AppCredential>;
    /**
     * `<테넌트>/<앱>` 마다 조직이 설치한 앱. 12단계까지는 조직마다 파일이었다. 2026-11-18 부터 조직 앱(출처 `org`)의 등록 줄만 읽고 쓰며, 사람이 추가한 앱은
     * `personApps` 다
     */
    appInstallations: Record<string, AppInstallation>;
    /** `<테넌트>/<사람>/<앱>` 마다 사람이 추가한 앱(2026-11-18) */
    personApps: Record<string, AppInstallation>;
    /** `<테넌트>/<사람>/<호스트>` 마다 드라이브 링크의 「항상 이 앱으로 열기」(2026-11-06) */
    linkPreferences: Record<string, LinkPreference>;
    /** 번호마다 앱 화면에 단 댓글의 스레드와 그 조직(2026-11-09) */
    widgetThreads: Record<string, StoredWidgetThread>;
    /** 스킬을 호출한 때마다 한 줄(2026-11-10) */
    skillCalls: Array<StoredSkillCall>;
    /** 번호마다 독립 스킬의 스토어 게시(전역, 2026-11-10) */
    skillListings: Record<string, SkillListing>;
    /** 조직이 게시된 줄을 추가한 기록 */
    skillListingAdds: Array<StoredSkillAdd>;
    /** 번호마다 앱 화면의 공유와 그 조직(2026-11-10) */
    widgetShares: Record<string, StoredWidgetShare>;
    /** 조직마다의 공유 설정(7단계). 이 칸이 생기기 전에 쓴 파일 DB(`.sessions/ledger`)에는 없어서 선택 칸이다 */
    widgetSharePolicies?: Record<string, StoredSharePolicy>;
    /** `<테넌트>/<앱>/<도구>` 마다 커넥터의 도구 권한(2026-11-08) */
    toolPermissions: Record<string, ToolPermission>;
    /** 번호마다 사람의 브라우저를 잇는 키(2026-11-09). 사람의 것이라 테넌트가 없다 */
    browserLinks: Record<string, BrowserLink>;
    /** 번호마다 그 사람의 확장에 낸 명령(2026-11-09) */
    browserCommands: Record<string, BrowserCommand>;
    /** `<사람>/<호스트>` 마다 「항상 허용」한 호스트(2026-11-09) */
    browserHosts: Record<string, BrowserHostGrant>;
    /** (조직, 자리, 사람, 규칙)마다 「항상 허용」으로 허락한 규칙(2026-11-11) */
    permissionRules: Record<string, StoredPermissionRule>;
    /** (조직, 사람, 종류, 번호)마다 사람이 DM 에서 끈 커넥터 · 스킬(2026-11-11) */
    turnedOff: Record<string, StoredToggle>;
    /** (조직, 객체 키)마다 지울 바이트(2026-11-23). 파일 DB 는 옛 팀 공간의 줄을 버리기만 하고 여기에 넣지 않는다(`file-store.ts` 의 `withoutTeams`) */
    byteSweep: Record<string, QueuedByte>;
    /** 테넌트마다 조직의 깃허브 앱 설치(2026-11-08) */
    githubInstallations: Record<string, GithubInstallation>;
    /** 번호마다 조직의 독립 스킬과, 스킬 번호마다 쌓인 버전(2026-11-06) */
    orgSkills: Record<string, OrgSkill>;
    skillVersions: Record<string, Array<SkillVersion>>;
    /** 토큰의 해시마다 드라이브 파일의 다운로드하기 주소(2026-11-06) */
    driveDownloads: Record<string, DriveDownload>;
    /** 번호마다 메모리의 날것(2026-11-06) */
    memoryCaptures: Record<string, MemoryCapture>;

    /** 번호마다 환경(13단계) */
    environments: Record<string, Environment>;
    /** 고용한 에이전트 번호마다 그 고용한 에이전트의 컴퓨터. 어느 설정으로 떴는지를 든다 */
    computers: Record<string, Computer>;

    /** 환경 번호마다 그 환경의 비밀(2026-11-08). 값은 봉인한 글로만 둔다 */
    environmentSecrets: Record<string, StoredEnvironmentSecrets>;
    /** 이메일마다 로컬 어댑터의 계정(12단계). 조직을 가리지 않는다 */
    localAccounts: Record<string, LocalAccount>;

    /** 번호마다 개발자 프로필(7c). 조직을 가리지 않는다 */
    publishers: Record<string, Publisher>;
    /** 번호마다 커넥터(7c). 조직을 가리지 않는다 */
    connectors: Record<string, Connector>;
    /** `<커넥터>/<프로필>` 마다 개발자가 콘솔에서 맺은 OAuth 연결(B2). 토큰은 봉인한 글로만 둔다 */
    connectorConnections: Record<string, ConnectorConnection>;
    /** 커넥터 번호마다 스캔. 덧붙인 턴이다 */
    connectorScans: Record<string, Array<ConnectorScan>>;
    /** 번호마다 앱 패키지 · 버전 · 제출 · 스토어의 목록(7c). 조직을 가리지 않는다 */
    appBundles: Record<string, AppBundle>;
    appVersions: Record<string, AppVersion>;
    appSubmissions: Record<string, AppSubmission>;
    /** 버전 번호마다 리뷰 초안 */
    appReviewDrafts: Record<string, ReviewDraft>;
    /** 제출 번호마다 심사의 이벤트. 덧붙인 턴이다 */
    reviewEvents: Record<string, Array<ReviewEvent>>;
    appListings: Record<string, AppListing>;
    /** 번호마다 평가 케이스와 평가 실행(7d-4). 묶음의 것이고 조직을 가리지 않는다 */
    evalCases: Record<string, EvalCase>;
    evalRuns: Record<string, EvalRun>;
    /** 번호마다 조직의 초대(12c). 토큰은 해시로만 둔다 */
    invitations: Record<string, Invitation>;
    /**
     * 조직마다 보관 기한으로 지울 때의 머리 번호(2026-11-19). 이벤트는 상태가 아니라 갈고리(`appendTenantLog`)에 두므로, 남은 이벤트를 모두 지워도
     * 번호가 이어지도록 지우는 때에만 적는다. 머리 번호는 이 값과 남은 이벤트의 마지막 번호 가운데 큰 것이다
     */
    logHeads: Record<string, number>;
    /** `<소비자>\u0000<테넌트>` 마다 소비자의 커서(2026-11-19) */
    logCursors: Record<string, number>;
}

export interface LedgerHooks
{
    readonly save: (state: LedgerState) => void;
    readonly appendEvent: (sessionId: string, entry: RecordingEntry) => void;
    readonly readEvents: (sessionId: string) => ReadonlyArray<RecordingEntry>;
    readonly removeEvents: (sessionId: string) => void;
    /**
     * 조직의 이벤트 로그(2026-11-19, `memory-tenant-log.ts`). 덧붙이기는 상태 파일을 다시 쓰지 않는다. 이벤트마다 상태 전체를 쓰면 쓰기가 몰릴 때
     * 서버가 멈추기 때문이다. 읽기는 남아 있는 이벤트를 번호 차례로 돌려주고, 바꾸기는 보관 기한으로 지울 때만 쓴다
     */
    readonly appendTenantLog: (tenantId: string, event: TenantEvent) => void;
    readonly readTenantLog: (tenantId: string) => ReadonlyArray<TenantEvent>;
    readonly replaceTenantLog: (tenantId: string, events: ReadonlyArray<TenantEvent>) => void;
    readonly tenantLogs: () => ReadonlyArray<string>;
    /** SDK 의 대화 기록(`memory-transcripts.ts`). 키는 `transcriptKeyOf` 이고, 적은 적 없는 키면 `undefined` 다 */
    readonly appendTranscript: (sessionId: string, key: string, entries: ReadonlyArray<TranscriptEntry>) => void;
    readonly readTranscript: (sessionId: string, key: string) => ReadonlyArray<TranscriptEntry> | undefined;
    readonly hasTranscript: (sessionId: string) => boolean;
    /** `os` 창구 · 대리 창구의 실행되는 턴을 둘 선반(`memory-system-turns.ts`). DB 를 다시 지어도 같은 선반을 넘기면 실행되는 턴이 남는다. 없으면 새로 만든다 */
    readonly turnShelf?: TurnShelf;
}

export const emptyLedger = (): LedgerState => ({
    tenants: {},
    sessions: {},
    projects: {},
    agents: {},
    versions: {},
    agentInstances: {},
    agentListings: {},
    agentListingVersions: {},
    marketListings: {},
    marketVersions: {},
    memoryStores: {},
    memories: {},
    memoryLog: {},
    members: {},
    invitees: {},
    spaces: {},
    driveFiles: {},
    driveLog: {},
    driveShares: {},
    projectTriggers: {},
    triggerSecrets: {},
    triggerRuns: [],
    workflows: {},
    workflowVersions: {},
    workflowRuns: {},
    workflowSteps: {},
    workflowWaits: {},
    workflowHooks: {},
    workflowAppSubscriptions: {},
    channelMessages: [],
    threadClosures: {},
    appGrants: {},
    appCalls: [],
    notifications: {},
    notificationReads: {},
    appWakes: {},
    tasks: {},
    sessionWakes: {},
    appCredentials: {},
    appInstallations: {},
    personApps: {},
    linkPreferences: {},
    widgetThreads: {},
    skillCalls: [],
    skillListings: {},
    skillListingAdds: [],
    widgetShares: {},
    widgetSharePolicies: {},
    toolPermissions: {},
    browserLinks: {},
    browserCommands: {},
    browserHosts: {},
    permissionRules: {},
    turnedOff: {},
    byteSweep: {},
    githubInstallations: {},
    orgSkills: {},
    skillVersions: {},
    driveDownloads: {},
    memoryCaptures: {},
    publishers: {},
    connectors: {},
    connectorScans: {},
    connectorConnections: {},
    appBundles: {},
    appVersions: {},
    appSubmissions: {},
    appReviewDrafts: {},
    reviewEvents: {},
    appListings: {},
    evalCases: {},
    evalRuns: {},
    environments: {},
    computers: {},
    environmentSecrets: {},
    localAccounts: {},
    invitations: {},
    logHeads: {},
    logCursors: {},
});

/** 표에서 번호로 찾되 그 테넌트의 행만 돌려준다. 다른 테넌트의 행은 없는 것으로 답한다 */
export const ofTenant = <T extends { readonly tenantId: string }>(table: Record<string, T>, tenantId: string, id: string): T | undefined =>
{
    const found = table[id];

    return found?.tenantId === tenantId ? found : undefined;
};

/** 그 테넌트의 사람이거나 그 테넌트가 고용한 에이전트인가 */
export const inTenant = (state: LedgerState, tenantId: string, actor: Actor): boolean =>
    actor.type === "user" ? state.members[tenantId]?.[actor.userId] !== undefined : ofTenant(state.agentInstances, tenantId, actor.instanceId) !== undefined;
