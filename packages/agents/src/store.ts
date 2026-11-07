import type { AppCall, AppCredential, CredentialHolder, AppGrant, AppInstallation, AppSubscription, AppWake, AppWakeStatus, AuditedApi, NewAppCall, NewAppCredential, NewAppGrant, NewAppInstallation, NewAppSubscription, NewAppWake } from "@os-playground/apps";
import type { RecordingEntry, RecordingHeader } from "@os-playground/session";

import type { ChannelMessage, ChannelScope, ThreadClosure } from "./channel";
import type { AgendaStore } from "./store-agenda";
import type { AttachmentStore } from "./store-attachments";
import type { CaptureStore } from "./store-captures";
import type { DriveDownloadStore } from "./store-drive-downloads";
import type { LinkPreferenceStore } from "./store-links";
import type { MarketplaceStore } from "./store-marketplace";
import type { ProxyTurnStore } from "./store-proxy-turns";
import type { SystemTurnStore } from "./store-system-turns";
import type { TranscriptStore } from "./store-transcripts";
import type { Computer, NewComputer } from "./computer";
import type { Agent, AgentConfig, AgentVersion } from "./definition";
import type { DeploymentRun, DeploymentStatus, HookTarget, NewRun, PausedReason, RunOutcome } from "./deployment";
import type { DriveEntry, DriveFile, DriveFileMeta, DriveSpace, FileAuthor, FileVersion, InlineVersion, SpaceScope } from "./drive";
import type { DriveBlob } from "./drive-bytes";
import type { FileShare, SharedEntry, ShareAccess } from "./drive-share";
import type { CloudConfig, ComputerSpec, Environment, EnvironmentDraft } from "./environment";
import type { LocalAccount, Membership } from "./identity";
import type { NewNotification, Notification } from "./inbox";
import type { Invitation, NewInvitation } from "./organization";
import type { Memory, MemoryActor, MemoryStore, MemoryVersion } from "./memory";
import type { Actor, AgentActor, ChannelVisibility, Member, ProjectStaffing, Team } from "./team";
import type { TeamTemplate, Template, TemplateRecord, TemplateVersion } from "./template";

/**
 * 장부의 포트. 커널이 세션 · 사건 · 프로젝트 · 정의 · 인스턴스 · 메모리, 그리고 조직의 사람 · 팀 · 드라이브 · 팀 템플릿 · 앱의 동의와 한 일 ·
 * 받은편지함 · 환경과 배포의 컴퓨터를 읽고 쓰는 연산이다.
 *
 * ⚠ **연산마다 메서드 하나다.** 구현은 셋이다: 메모리(`memoryStore`, 테스트의 기준), 파일(`.sessions/`, DB 없이 도는 개발),
 *    Postgres(Supabase). 계약 테스트 한 벌(`./contract`)이 셋을 함께 잰다.
 * ⚠ **읽기는 모두 테넌트로 좁힌다.** 다른 테넌트의 행은 없는 것으로 답한다(부재). Postgres 에서는 RLS 가 같은 규칙을 한 번 더 지킨다.
 * ⚠ 사건은 덧붙이기만 한다. 차례는 덧붙인 순서다.
 */
export interface Tenant
{
    readonly id: string;
    readonly name: string;
}

export interface SessionRecord
{
    readonly id: string;
    readonly tenantId: string;
    /** 녹취와 같은 머리. 첫 말 · 모델 · 연 시각 · SDK 판 · 실물인지 재생인지 */
    readonly header: RecordingHeader;
    readonly title?: string;
    readonly archived: boolean;
    readonly pinned: boolean;
    readonly projectId?: string;
    readonly instanceId?: string;
    readonly agentId?: string;
    readonly agentVersion?: number;
    /** 채널 스레드의 세션이면 그 스레드의 뿌리 메시지. 세션은 (스레드, 배포)마다 하나다 */
    readonly threadId?: string;
    /**
     * 세션이 돈 환경(Managed Agents 의 `environment_id`). 배포가 연 세션은 그 배포의 환경을, 배포 없는 세션은 조직의 기본 환경을 적는다.
     * 13단계 전에 연 세션은 마이그레이션이 기본 환경으로 채웠고, 파일 장부의 옛 줄에는 없다
     */
    readonly environmentId?: string;
    /** 세션을 연 사람(12단계). 사람 없이 연 세션(일정 · 웹훅 · 앱 이벤트)과 12단계 전의 세션에는 없다 */
    readonly openedBy?: string;
    readonly createdAt: string;
    readonly updatedAt: string;
}

export type NewSession = Omit<SessionRecord, "archived" | "pinned" | "updatedAt"> & { readonly pinned?: boolean };

export interface SessionPatch
{
    readonly title?: string;
    readonly archived?: boolean;
    readonly pinned?: boolean;
}

export interface ProjectMessage
{
    readonly text: string;
    readonly threadId: string;
    readonly at: string;
}

/**
 * 프로젝트. 스레드 여럿과 코디네이터에게 한 말에, 참여한 팀 · 연 팀 · 코디네이터 에이전트 · 따로 초대한 이가 붙는다.
 *
 * ⚠ **코디네이터는 늘 있고 에이전트(배포)다.** 장부는 코디네이터 없이 프로젝트를 만들지 않고, 사람으로 바꾸지도 비우지도 않는다
 *    (`docs/decisions/2026-11-06-프로젝트의-코디네이터는-에이전트만-맡는다.md`).
 * ⚠ 장부는 공개 여부(`visibility`, 12b)를 늘 채워 돌려준다. 12b 전의 프로젝트는 공개다.
 * ⚠ 목적(`purpose`)은 칸이 없으면 아직 적은 적이 없는 것이고, 빈 글은 비운 것이다. 장부는 받은 글을 그대로 둔다.
 */
export interface Project extends ProjectStaffing
{
    readonly id: string;
    readonly tenantId: string;
    readonly name: string;
    /** 프로젝트 채널의 목적(200자). 없으면 아직 적은 적이 없다 */
    readonly purpose?: string;
    readonly createdAt: string;
    readonly pinned: boolean;
    readonly messages: ReadonlyArray<ProjectMessage>;
}

export interface NewProject
{
    readonly id: string;
    readonly name: string;
    readonly createdAt: string;
    readonly pinned: boolean;
    /** 참여한 팀. 차례대로 선다 */
    readonly teamIds?: ReadonlyArray<string>;
    /** 연 팀. 참여한 팀 가운데 하나여야 한다 */
    readonly originTeamId?: string;
    /** 코디네이터 에이전트. 그 조직의 배포여야 한다 */
    readonly coordinator: AgentActor;
    /** 프로젝트 채널의 공개 여부. 주지 않으면 공개다 */
    readonly visibility?: ChannelVisibility;
    /** 프로젝트 채널의 목적. 주지 않으면 칸이 없다 */
    readonly purpose?: string;
}

/**
 * 인스턴스(고용). 화면에서는 Managed Agents 처럼 「배포」라고 부른다(사람의 요청). 칸도 배포의 것을 따른다: 에이전트와 고정한
 * 버전(없으면 최신) · 초기 메시지 · 예산 · 일정(cron). 여기에 우리 것인 홈 폴더와 메모리 저장소를 더한다.
 */
export interface Instance
{
    readonly id: string;
    readonly tenantId: string;
    readonly agentId: string;
    /** 고정한 정의의 버전. 없으면 세션을 열 때의 최신 버전을 쓴다 */
    readonly agentVersion?: number;
    /** 실행마다 에이전트에게 보내는 첫 말(Managed Agents 의 initial_events 의 user.message) */
    readonly initialMessage?: string;
    /** 한 세션의 예산(달러). 넘으면 세션을 멈춘다 */
    readonly budgetUsd?: number;
    /** 일정 실행. IANA 시간대의 벽시계로 맞춘다(`cron.ts`) */
    readonly schedule?: { readonly type: "cron"; readonly expression: string; readonly timezone: string };
    /** 처음에는 활성이다. 멈추면 일정과 웹훅이 깨우지 않고, 보관하면 더 바꾸지 못한다 */
    readonly status: DeploymentStatus;
    readonly pausedReason?: PausedReason;
    /** 상태를 마지막으로 바꾼 때. 되살린 뒤에는 그다음 예약 시각부터 돈다 */
    readonly statusChangedAt?: string;
    /** 웹훅이 오면 새 세션을 열지, 마지막 세션에 이어 말할지 */
    readonly hookTarget: HookTarget;
    readonly name: string;
    /**
     * 배포가 가리키는 환경. 컴퓨터의 규격이다. 같은 정의라도 배포마다 다른 환경을 줄 수 있다(에이전트는 환경을 가리키지 않는다).
     * 비었으면 조직의 기본 환경이다(파일 장부의 옛 줄 · 환경 없이 고용한 줄)
     */
    readonly environmentId?: string;
    /** 인스턴스의 홈 폴더. 세션마다 새로 펼치지 않고 같은 폴더에서 일한다 */
    readonly home: string;
    readonly memoryStoreId: string;
    readonly hiredAt: string;
}

/** 고용할 때 받는 칸. 상태는 활성으로 서고, 웹훅은 고르지 않으면 새 세션을 연다 */
export type NewInstance = Omit<Instance, "tenantId" | "status" | "pausedReason" | "statusChangedAt" | "hookTarget"> & { readonly hookTarget?: HookTarget };

export interface InstancePatch
{
    readonly status?: DeploymentStatus;
    /** `null` 이면 까닭을 지운다 */
    readonly pausedReason?: PausedReason | null;
    readonly hookTarget?: HookTarget;
    /** 가리킬 환경을 바꾼다. 그 테넌트의 보관하지 않은 환경이어야 한다 */
    readonly environmentId?: string;
}

/** 환경을 만들 때 받는 칸 */
export type NewEnvironment = EnvironmentDraft & { readonly id: string; readonly now: string };

/** 환경의 고칠 칸. 받은 칸만 바꾼다. 설명을 `null` 로 주면 지운다 */
export interface EnvironmentPatch
{
    readonly name?: string;
    readonly description?: string | null;
    readonly config?: CloudConfig;
    readonly computer?: ComputerSpec;
}

/** 사람의 쿠키 없이 들어오는 길이 조직을 찾는 줄. 번호는 조직을 가리지 않고 하나뿐이다 */
export interface TenantRow
{
    readonly kind: "deployment" | "app_subscription";
    readonly id: string;
}

export interface Store extends MarketplaceStore, LinkPreferenceStore, AgendaStore, DriveDownloadStore, CaptureStore, AttachmentStore, TranscriptStore, SystemTurnStore, ProxyTurnStore
{
    readonly kind: "memory" | "file" | "postgres";

    /**
     * 조직을 가리지 않는 읽기(12단계). 관문과 사람 없이 도는 길만 쓴다. 조직 모두(일정 · 채널의 하루가 조직마다 깨운다), 사람 하나의
     * 소속(조직 레일), 줄 하나의 조직(웹훅 · 앱 이벤트), 로컬 어댑터의 계정이다. 목록은 모두 조직 번호 차례다
     */
    listTenants(): Promise<ReadonlyArray<Tenant>>;
    listMemberships(userId: string): Promise<ReadonlyArray<Membership>>;
    /** 없는 줄이면 `undefined` 다 */
    locateTenant(row: TenantRow): Promise<string | undefined>;
    /** 로컬 계정을 세운다. 같은 이메일의 계정이 있으면 덮지 않고 있던 것을 돌려준다 */
    ensureLocalAccount(account: LocalAccount): Promise<LocalAccount>;
    findLocalAccount(email: string): Promise<LocalAccount | undefined>;
    /** 로컬 계정의 이름을 바꾼다. 이메일 · 번호 · 비밀번호는 그대로다. 없는 이메일이면 `undefined` 다 */
    renameLocalAccount(email: string, name: string): Promise<LocalAccount | undefined>;
    /** 사람 번호로 로컬 계정을 찾는다. 초대를 받는 사람의 이메일을 알아낼 때 쓴다(12c) */
    findLocalAccountByUser(userId: string): Promise<LocalAccount | undefined>;
    /** 토큰의 해시로 초대를 찾는다(12c). 링크를 연 사람은 아직 어느 조직인지 모르므로 조직을 가리지 않는다 */
    findInvitation(tokenHash: string): Promise<Invitation | undefined>;

    /**
     * 조직을 세운다. 조직의 「전체」 팀이 없으면 함께 세우고 조직의 사람을 모두 넣는다(`team.ts` 의 `EVERYONE_TEAM_NAME`).
     * `now` 는 그 팀을 세운 때와 팀원이 된 때다. 주지 않으면 메모리 장부는 `LEDGER_EPOCH` 를, Postgres 는 DB 의 시각을 적는다
     */
    ensureTenant(tenant: Tenant, now?: string): Promise<void>;

    createSession(session: NewSession): Promise<SessionRecord>;
    getSession(tenantId: string, id: string): Promise<SessionRecord | undefined>;
    /** `threadIds` 를 주면 그 스레드들의 세션만 돌려준다 */
    listSessions(
        tenantId: string,
        filter?: { readonly projectId?: string; readonly archived?: boolean; readonly instanceId?: string; readonly threadIds?: ReadonlyArray<string> },
    ): Promise<ReadonlyArray<SessionRecord>>;
    updateSession(tenantId: string, id: string, patch: SessionPatch, now: string): Promise<SessionRecord | undefined>;
    deleteSession(tenantId: string, id: string): Promise<boolean>;
    appendEvent(sessionId: string, entry: RecordingEntry, now: string): Promise<void>;
    /** 그 세션의 사건. `from` 을 주면 그 차례(0부터)부터 읽는다. 다른 인스턴스가 덧붙인 사건을 이어 읽을 때 쓴다 */
    readEvents(sessionId: string, from?: number): Promise<ReadonlyArray<RecordingEntry>>;

    /** 다른 테넌트의 팀이나 조직 밖의 코디네이터를 적었거나, 연 팀이 참여한 팀에 없으면 열지 않고 `undefined` 를 돌려준다 */
    createProject(tenantId: string, project: NewProject): Promise<Project | undefined>;
    getProject(tenantId: string, id: string): Promise<Project | undefined>;
    listProjects(tenantId: string): Promise<ReadonlyArray<Project>>;
    /** 이름 · 고정 · 목적을 고친다. 준 칸만 바꾼다 */
    updateProject(tenantId: string, id: string, patch: { readonly name?: string; readonly pinned?: boolean; readonly purpose?: string }): Promise<Project | undefined>;
    addProjectMessage(tenantId: string, projectId: string, message: ProjectMessage): Promise<Project | undefined>;
    /** 조직의 사람이나 에이전트를 따로 초대한다. 이미 초대했으면 그대로 둔다. 조직 밖의 이는 `undefined` 다 */
    inviteToProject(tenantId: string, projectId: string, invitee: Actor, now: string): Promise<Project | undefined>;
    /** 코디네이터 에이전트를 바꾼다. 비우지 못한다. 조직 밖의 배포는 `undefined` 다. 참여한 에이전트 가운데서 고르는 일은 커널이 판정한다 */
    setProjectCoordinator(tenantId: string, projectId: string, coordinator: AgentActor): Promise<Project | undefined>;

    /** 채널 본문에 메시지를 남긴다. 그 테넌트에 없는 팀이나 프로젝트의 채널이거나 조직 밖의 쓴 이면 `undefined` 다 */
    addChannelMessage(tenantId: string, message: Omit<ChannelMessage, "tenantId">): Promise<ChannelMessage | undefined>;
    getChannelMessage(tenantId: string, id: string): Promise<ChannelMessage | undefined>;
    /** 그 채널의 본문. 남긴 차례다 */
    listChannelMessages(tenantId: string, channel: ChannelScope): Promise<ReadonlyArray<ChannelMessage>>;
    /**
     * 스레드가 끝났다고 적는다(10c-5). 이미 끝났으면 이번 기록으로 바꾼다. 그 테넌트에 없는 메시지이거나 조직 밖의 끝낸 이면 `undefined` 다.
     */
    closeThread(tenantId: string, closure: Omit<ThreadClosure, "tenantId">): Promise<ThreadClosure | undefined>;
    /** 끝난 스레드를 다시 연다(끝남을 지운다). 끝나 있지 않았으면 `false` 다 */
    reopenThread(tenantId: string, messageId: string): Promise<boolean>;
    /** 그 뿌리 메시지들 가운데 끝난 스레드의 기록 */
    listThreadClosures(tenantId: string, messageIds: ReadonlyArray<string>): Promise<ReadonlyArray<ThreadClosure>>;

    /** 조직의 사람을 세운다. 이미 있으면 역할과 이름을 바꾼다. 조직에서 뺀 사람이면 다시 구성원이 된다. 그 사람은 조직의 「전체」 팀에 든다(`now` 는 `ensureTenant` 와 같다) */
    ensureMember(tenantId: string, member: Omit<Member, "tenantId">, now?: string): Promise<Member>;
    /** 조직의 사람. 뺀 사람은 없다 */
    listMembers(tenantId: string): Promise<ReadonlyArray<Member>>;
    /** 구성원의 역할을 바꾼다(12c). 구성원이 아니면(뺀 사람 · 다른 조직의 사람) `undefined` 다 */
    setMemberRole(tenantId: string, userId: string, role: Member["role"]): Promise<Member | undefined>;
    /**
     * 구성원을 뺀다(12c). 명부와 소속에서 빠지고 팀원 · 프로젝트의 초대에서도 빠진다. 그 사람이 남긴 메시지 · 끝낸 스레드 · 연 세션은
     * 남는다. 구성원이 아니었으면 `false` 다
     */
    removeMember(tenantId: string, userId: string, now: string): Promise<boolean>;

    /** 초대를 적는다(12c). 초대한 이가 그 조직의 구성원이 아니면 `undefined` 다 */
    createInvitation(tenantId: string, invitation: NewInvitation): Promise<Invitation | undefined>;
    /** 그 조직의 초대 모두. 만든 차례다 */
    listInvitations(tenantId: string): Promise<ReadonlyArray<Invitation>>;
    /** 받지 않은 초대를 취소한다. 이미 취소했으면 처음 취소한 때를 둔다. 받은 초대나 없는 초대는 `undefined` 다 */
    revokeInvitation(tenantId: string, id: string, now: string): Promise<Invitation | undefined>;
    /** 받지도 취소하지도 않은 초대를 받았다고 적는다. 둘이 함께 받아도 하나만 받는다. 아니면 `undefined` 다. 만료는 도메인이 판정한다 */
    acceptInvitation(tenantId: string, id: string, accepted: { readonly userId: string; readonly now: string }): Promise<Invitation | undefined>;

    /** 팀을 만든다. 공개 여부를 주지 않으면 공개다. 팀과 프로젝트의 읽기는 공개 여부를 늘 채워 돌려준다(12b 전의 줄은 공개). 목적은 주지 않으면 칸이 없다 */
    createTeam(tenantId: string, team: { readonly id: string; readonly name: string; readonly createdAt: string; readonly visibility?: ChannelVisibility; readonly purpose?: string }): Promise<Team>;
    /** 팀 채널의 목적을 적는다(빈 글은 비운 것). 그 테넌트에 없는 팀이면 `undefined` 다. 상한은 도메인의 `purposeVerdict` 가 잰다 */
    setTeamPurpose(tenantId: string, teamId: string, purpose: string): Promise<Team | undefined>;
    getTeam(tenantId: string, id: string): Promise<Team | undefined>;
    listTeams(tenantId: string): Promise<ReadonlyArray<Team>>;
    /** 조직의 사람이나 고용한 에이전트를 팀원으로 더한다. 이미 팀원이면 그대로 둔다. 없는 팀이나 조직 밖의 이는 `undefined` 다 */
    addTeamMember(tenantId: string, teamId: string, member: Actor, now: string): Promise<Team | undefined>;
    /** 팀원을 뺀다. 팀장이었으면 팀장 자리가 빈다 */
    removeTeamMember(tenantId: string, teamId: string, member: Actor): Promise<Team | undefined>;
    /** 팀장을 정하거나 비운다(`null`). 그 팀의 에이전트 팀원이 아니면 `undefined` 다 */
    setTeamLead(tenantId: string, teamId: string, instanceId: string | null): Promise<Team | undefined>;

    /** 그 범위의 공간을 세운다. 이미 있으면 있던 공간을 돌려준다. 그 테넌트에 없는 팀 · 프로젝트 · 배포 · 사람이면 `undefined` 다 */
    ensureSpace(tenantId: string, space: { readonly id: string; readonly scope: SpaceScope; readonly createdAt: string }): Promise<DriveSpace | undefined>;
    getSpace(tenantId: string, scope: SpaceScope): Promise<DriveSpace | undefined>;
    /** 공간의 지금 파일. 경로 차례이고 내용은 싣지 않는다 */
    listDriveFiles(tenantId: string, spaceId: string): Promise<ReadonlyArray<DriveEntry>>;
    /** 지금 파일 한 줄. 내용 대신 몸(바이트의 자리, 옮기기 전의 판이면 그 글)을 든다 */
    readDriveFile(tenantId: string, spaceId: string, path: string): Promise<DriveFile | undefined>;
    /**
     * 쓰거나(바이트의 자리 `blob`) 지운다(`null`). 판 번호가 하나 오른 판을 돌려준다. 바뀐 것이 없으면(같은 해시와 형식) `unchanged`,
     * 기준 판(`baseVersion`, 처음 쓰는 파일은 0)이 지금 판과 다르면 같은 내용이어도 `conflict`, 그 테넌트에 없는 공간이면 `undefined` 다.
     *
     * ⚠ 바이트는 커널이 바이트 저장소에 먼저 두고 그 자리를 넘긴다. 장부는 바이트를 보지 않는다.
     * ⚠ 파일의 번호(`fileId`)는 그 경로에 판이 하나도 없을 때만 쓴다. 판이 있으면(지운 뒤에 다시 써도) 있던 번호를 이어 쓴다.
     * ⚠ 지우면 그 파일의 공유도 함께 거둔다. 같은 경로에 다시 써서 번호가 같아도 공유는 되살아나지 않는다.
     * ⚠ `meta` 는 새 판의 frontmatter 다(메모리 파일만). 주지 않으면 지금 파일의 줄에 meta 가 없다.
     */
    writeDriveFile(
        tenantId: string,
        spaceId: string,
        change: { readonly id: string; readonly fileId: string; readonly path: string; readonly blob: DriveBlob | null; readonly author: FileAuthor; readonly now: string; readonly baseVersion?: number; readonly meta?: DriveFileMeta },
    ): Promise<FileVersion | "unchanged" | "conflict" | undefined>;
    /** 지금 파일의 meta 를 적는다. 지금 판이 `version` 일 때만 적고 `true` 다. 판이 바뀌었거나 없는 파일이면 `false` 다(이미 있던 파일을 옮기는 길) */
    setDriveFileMeta(tenantId: string, spaceId: string, path: string, version: number, meta: DriveFileMeta): Promise<boolean>;
    driveFileVersions(tenantId: string, spaceId: string, path: string): Promise<ReadonlyArray<FileVersion>>;
    /**
     * 옮기기 전의 판(`inline`) 하나를 바이트 저장소로 옮긴 자리(`stored`)로 바꾼다. 그 판이 지금 파일이면 지금 파일의 줄도 함께 바꾼다.
     * 바꿨으면 `true`, 이미 옮겼거나 없는 판이면 `false` 다.
     *
     * ⚠ 판의 다른 칸(번호 · 동작 · 쓴 이 · 때)은 그대로다. 덧붙이기만 하는 판에서 고칠 수 있는 것은 이 한 가지뿐이다.
     */
    moveDriveVersion(tenantId: string, spaceId: string, versionId: string, blob: DriveBlob): Promise<boolean>;
    /** 그 조직에서 아직 옮기지 않은 판. 오래된 차례로 `limit` 개까지다. 옮기는 스크립트가 쓴다 */
    listInlineDriveVersions(tenantId: string, limit: number): Promise<ReadonlyArray<InlineVersion>>;
    /**
     * 파일 하나를 다른 공간에 공유하거나, 이미 공유했으면 그 권한을 바꾼다. 파일 하나 · 공유받는 공간 하나에 한 줄이라 다시 공유하면 번호와
     * 처음 공유한 때는 두고 권한 · 공유한 사람 · 바꾼 때만 바꾼다. 그 공간(`spaceId`)의 지금 파일이 아닌 번호, 주인 공간 자신, 그 테넌트에
     * 없는 공간, 그 테넌트의 사람이 아닌 이면 `undefined` 다.
     *
     * ⚠ 누가 공유할 수 있는지는 도메인의 `shareVerdict` 가 판정한다. 장부는 참조가 맞는지만 지킨다.
     */
    shareDriveFile(
        tenantId: string,
        share: { readonly id: string; readonly spaceId: string; readonly fileId: string; readonly targetSpaceId: string; readonly access: ShareAccess; readonly sharedBy: string; readonly now: string },
    ): Promise<FileShare | undefined>;
    /** 공유를 거둔다. 거뒀으면 `true`, 없는 공유면 `false` 다 */
    unshareDriveFile(tenantId: string, fileId: string, targetSpaceId: string): Promise<boolean>;
    /** 파일 하나의 공유. 처음 공유한 차례다 */
    listFileShares(tenantId: string, fileId: string): Promise<ReadonlyArray<FileShare>>;
    /** 그 공간이 공유받은 파일. 주인 공간의 지금 파일 줄과 함께 경로 차례로 준다 */
    listSharedInto(tenantId: string, targetSpaceId: string): Promise<ReadonlyArray<SharedEntry>>;

    createAgent(tenantId: string, agent: { readonly id: string; readonly config: AgentConfig; readonly now: string }): Promise<Agent>;
    /** 바꾸면 새 버전을, 바뀐 것이 없으면 지금을, 버전이 어긋나면 `conflict` 를 돌려준다 */
    updateAgent(tenantId: string, id: string, config: AgentConfig, now: string, expectedVersion?: number): Promise<Agent | "conflict" | undefined>;
    getAgent(tenantId: string, id: string): Promise<Agent | undefined>;
    getAgentVersion(tenantId: string, id: string, version: number): Promise<AgentVersion | undefined>;
    listAgents(tenantId: string): Promise<ReadonlyArray<Agent>>;
    listAgentVersions(tenantId: string, id: string): Promise<ReadonlyArray<AgentVersion>>;

    createTemplate(tenantId: string, template: { readonly id: string; readonly content: Template; readonly now: string }): Promise<TemplateRecord>;
    /** 바꾸면 새 버전을, 바뀐 것이 없으면 지금을, 버전이 어긋나면 `conflict` 를 돌려준다. 정의의 고침과 같은 규칙이다 */
    updateTemplate(tenantId: string, id: string, content: Template, now: string, expectedVersion?: number): Promise<TemplateRecord | "conflict" | undefined>;
    getTemplate(tenantId: string, id: string): Promise<TemplateRecord | undefined>;
    getTemplateVersion(tenantId: string, id: string, version: number): Promise<TemplateVersion | undefined>;
    /** 만든 차례다. 템플릿마다 지금 버전의 내용을 준다 */
    listTemplates(tenantId: string): Promise<ReadonlyArray<TemplateRecord>>;
    listTemplateVersions(tenantId: string, id: string): Promise<ReadonlyArray<TemplateVersion>>;
    /** 팀이 도는 템플릿을 적는다. 이미 있으면 바꾼다. 그 테넌트의 팀 · 사람 · 배포(와 그 정의)가 아니면 `undefined` 다 */
    setTeamTemplate(tenantId: string, link: Omit<TeamTemplate, "tenantId">): Promise<TeamTemplate | undefined>;
    getTeamTemplate(tenantId: string, teamId: string): Promise<TeamTemplate | undefined>;

    /**
     * 환경(13단계). Managed Agents 의 Environment 처럼 따로 있는 객체이고 배포 · 세션이 가리킨다. 버전이 없어서 고치면 그 자리에서 바뀐다.
     * 목록은 만든 차례다
     */
    createEnvironment(tenantId: string, environment: NewEnvironment): Promise<Environment>;
    /** 조직의 기본 환경을 세운다. 이미 있으면 받은 칸은 버리고 있던 것을 돌려준다. 조직마다 하나다 */
    ensureDefaultEnvironment(tenantId: string, environment: NewEnvironment): Promise<Environment>;
    defaultEnvironment(tenantId: string): Promise<Environment | undefined>;
    getEnvironment(tenantId: string, id: string): Promise<Environment | undefined>;
    listEnvironments(tenantId: string): Promise<ReadonlyArray<Environment>>;
    /** 받은 칸만 바꾸고 고친 때를 적는다. 보관한 환경은 읽기만 해서 `archived` 다 */
    updateEnvironment(tenantId: string, id: string, patch: EnvironmentPatch, now: string): Promise<Environment | "archived" | undefined>;
    /** 보관한다. 이미 보관했으면 처음 보관한 때를 둔다. 기본 환경은 보관하지 못해 `default` 다 */
    archiveEnvironment(tenantId: string, id: string, now: string): Promise<Environment | "default" | undefined>;
    /** 지운다. 가리키는 배포나 세션이 있으면 `in_use`, 기본 환경이면 `default` 다(Managed Agents 는 가리키는 세션이 없을 때만 지운다) */
    deleteEnvironment(tenantId: string, id: string): Promise<"deleted" | "in_use" | "default" | undefined>;

    /** 배포의 컴퓨터를 적는다. 배포마다 한 줄이라 다시 적으면 바꾼다. 그 테넌트에 없는 배포면 `undefined` 다 */
    saveComputer(tenantId: string, computer: NewComputer): Promise<Computer | undefined>;
    getComputer(tenantId: string, deploymentId: string): Promise<Computer | undefined>;

    /** 환경을 적었으면 그 테넌트의 보관하지 않은 환경이어야 고용한다. 아니면 `undefined` 다 */
    hire(tenantId: string, instance: NewInstance): Promise<Instance | undefined>;
    getInstance(tenantId: string, id: string): Promise<Instance | undefined>;
    listInstances(tenantId: string, agentId?: string): Promise<ReadonlyArray<Instance>>;
    /**
     * 상태 · 까닭 · 웹훅이 이을 곳 · 환경을 바꾼다. 상태를 주면 그 시각을 적는다. 보관한 배포는 바꾸지 않고 `archived` 를 돌려준다.
     * 그 테넌트의 보관하지 않은 환경이 아니면 바꾸지 않고 `undefined` 다
     */
    updateInstance(tenantId: string, id: string, patch: InstancePatch, now: string): Promise<Instance | "archived" | undefined>;

    /** 실행을 시작으로 잡는다. 같은 배포의 같은 예약 시각이나 같은 웹훅 사건 번호가 이미 있으면 잡지 않고 `undefined` 다 */
    startRun(tenantId: string, run: NewRun): Promise<DeploymentRun | undefined>;
    /** 시작한 실행을 세션 번호나 오류로 끝낸다. 이미 끝난 실행은 그대로 두고 `undefined` 다 */
    settleRun(tenantId: string, id: string, outcome: RunOutcome, now: string): Promise<DeploymentRun | undefined>;
    /** 한 배포의 실행 기록. 최근 것이 앞이다 */
    listRuns(tenantId: string, deploymentId: string, limit?: number): Promise<ReadonlyArray<DeploymentRun>>;
    /** 배포의 들어오는 웹훅 비밀을 정한다. 있으면 덮는다 */
    setHookSecret(tenantId: string, deploymentId: string, secret: string, now: string): Promise<boolean>;
    getHookSecret(tenantId: string, deploymentId: string): Promise<string | undefined>;

    /**
     * 앱이 배포를 깨우는 구독을 세운다(8b). 같은 앱 · 같은 배포의 구독이 있으면 번호와 만든 때는 두고 사건 이름 · 비밀 · 상태를
     * 바꾼다. 그 테넌트에 없는 배포면 `undefined` 다
     */
    saveAppSubscription(tenantId: string, subscription: NewAppSubscription): Promise<AppSubscription | undefined>;
    getAppSubscription(tenantId: string, id: string): Promise<AppSubscription | undefined>;
    /** 구독의 목록. 앱이나 배포로 좁히고, 만든 차례다 */
    listAppSubscriptions(tenantId: string, filter?: { readonly appId?: string; readonly deploymentId?: string }): Promise<ReadonlyArray<AppSubscription>>;
    deleteAppSubscription(tenantId: string, id: string): Promise<boolean>;

    /** 앱의 동의를 적는다(9단계). 같은 앱의 기록이 있으면 처음 동의한 때는 두고 권한과 고친 때를 바꾼다 */
    saveAppGrant(tenantId: string, grant: NewAppGrant): Promise<AppGrant>;
    getAppGrant(tenantId: string, appId: string): Promise<AppGrant | undefined>;
    /** 앱 번호 차례다 */
    listAppGrants(tenantId: string): Promise<ReadonlyArray<AppGrant>>;
    deleteAppGrant(tenantId: string, appId: string): Promise<boolean>;

    /** 앱이 한 일을 한 줄 덧붙인다. 고치거나 지우는 연산은 없다 */
    recordAppCall(tenantId: string, call: NewAppCall): Promise<AppCall>;
    /** 앱이 한 일. 앱 · 세션 · API 로 좁히고, 최근 것이 앞이다. `limit` 을 주지 않으면 모두다 */
    listAppCalls(tenantId: string, filter?: { readonly appId?: string; readonly sessionId?: string; readonly api?: AuditedApi; readonly limit?: number }): Promise<ReadonlyArray<AppCall>>;

    addNotification(tenantId: string, notification: NewNotification): Promise<Notification>;
    /** 받은편지함. 최근 것이 앞이다. `unread` 면 읽지 않은 것만 준다 */
    listNotifications(tenantId: string, filter?: { readonly unread?: boolean; readonly limit?: number }): Promise<ReadonlyArray<Notification>>;
    /** 읽음으로 적는다. 이미 읽었으면 처음 읽은 때를 둔다. 없는 알림은 `undefined` 다 */
    markNotificationRead(tenantId: string, id: string, now: string): Promise<Notification | undefined>;

    /** 앱이 청한 다시 깨우기를 적는다. 그 테넌트에 없는 배포면 `undefined` 다 */
    scheduleAppWake(tenantId: string, wake: NewAppWake): Promise<AppWake | undefined>;
    /** 때가 온(`at <= now`) 기다리는 다시 깨우기. 이른 것이 앞이다 */
    dueAppWakes(tenantId: string, now: string): Promise<ReadonlyArray<AppWake>>;
    /** 기다리는 다시 깨우기를 끝낸다. 이미 끝났거나 없으면 `undefined` 다. 깨우는 쪽이 둘이어도 하나만 끝낸다 */
    settleAppWake(tenantId: string, id: string, settled: { readonly status: Exclude<AppWakeStatus, "pending">; readonly runId?: string; readonly now: string }): Promise<AppWake | undefined>;
    /** 배포나 앱으로 좁히고, 때의 차례다 */
    listAppWakes(tenantId: string, filter?: { readonly deploymentId?: string; readonly appId?: string }): Promise<ReadonlyArray<AppWake>>;

    /**
     * 앱의 자격 증명 금고(7b-2). 테넌트 하나 · 앱 하나 · 주인(`holder`: `org` · `team:` · `project:` · `person:`) 하나에 한 줄이다. 다시 적으면
     * 만든 때는 두고 나머지 칸을 받은 대로 바꾸며, 받지 않은 칸은 비운다. 봉인한 글(`sealed` · `pending`)은 풀지 않고 받은 그대로 돌려준다.
     * 주인을 싣기 전에 적힌 줄은 조직 공개(`org`)로 읽는다
     */
    saveAppCredential(tenantId: string, credential: NewAppCredential): Promise<AppCredential>;
    getAppCredential(tenantId: string, appId: string, holder: CredentialHolder): Promise<AppCredential | undefined>;
    /** 그 테넌트의 자격 증명. 앱 번호, 그다음 주인의 바이트 차례다 */
    listAppCredentials(tenantId: string): Promise<ReadonlyArray<AppCredential>>;
    deleteAppCredential(tenantId: string, appId: string, holder: CredentialHolder): Promise<boolean>;
    /**
     * 자격 증명 한 줄을 잠그고 `work` 를 돌린다. 같은 테넌트 · 같은 앱 · 같은 주인의 잠금은 하나씩만 들어오고, 기다린 쪽은 앞선 쪽이 끝난 뒤에
     * 들어와 앞선 쪽이 적은 줄을 읽는다. 토큰 갱신이 서버 여럿에서 겹치지 않게 하는 자리다(돌리는 갱신 토큰을 두 번 내밀면 인가 서버가
     * 연결을 철회한다). 주인이 다르면 토큰도 달라서 서로 기다리지 않는다. `work` 가 던지면 잠금을 풀고 그대로 던진다. 메모리 · 파일 장부는
     * 프로세스 안에서, Postgres 는 DB 에서 잠근다
     */
    lockAppCredential<T>(tenantId: string, appId: string, holder: CredentialHolder, work: () => Promise<T>): Promise<T>;

    /**
     * 조직이 설치한 앱(12단계까지는 조직마다 파일이었다). 테넌트 하나 · 앱 번호 하나에 한 줄이다. 다시 설치하면 처음 설치한 때는 두고
     * 매니페스트와 고친 때를 바꾼다. 매니페스트는 커널이 검사를 지난 것만 넘기고, 장부는 받은 그대로 돌려준다
     */
    saveAppInstallation(tenantId: string, installation: NewAppInstallation): Promise<AppInstallation>;
    getAppInstallation(tenantId: string, appId: string): Promise<AppInstallation | undefined>;
    /** 그 테넌트가 설치한 앱. 처음 설치한 차례이고, 같은 때면 앱 번호 차례다 */
    listAppInstallations(tenantId: string): Promise<ReadonlyArray<AppInstallation>>;
    deleteAppInstallation(tenantId: string, appId: string): Promise<boolean>;

    createMemoryStore(tenantId: string, store: { readonly id: string; readonly name: string; readonly description?: string; readonly createdAt: string }): Promise<MemoryStore>;
    getMemoryStore(tenantId: string, id: string): Promise<MemoryStore | undefined>;
    /**
     * 저장소의 기억. 범위(12b, `org` · `team:<번호>` · `project:<번호>` · `person:<사람 번호>`)를 주면 그 범위만, 주지 않으면 모든 범위를
     * 범위 · 경로 차례로 준다. 범위 없이 적은 지난 기억은 조직 공개(`org`)로 읽힌다
     */
    listMemories(tenantId: string, storeId: string, scope?: string): Promise<ReadonlyArray<Memory>>;
    /**
     * 쓰거나(`content`) 지운다(`null`). 바뀐 것이 없으면 판을 쌓지 않고 `undefined` 를 돌려준다. 같은 경로라도 범위가 다르면 다른 기억이고,
     * 범위를 주지 않으면 조직 공개다
     */
    writeMemory(
        tenantId: string,
        storeId: string,
        change: { readonly id: string; readonly path: string; readonly content: string | null; readonly actor: MemoryActor; readonly now: string; readonly scope?: string },
    ): Promise<MemoryVersion | undefined>;
    /** 판의 내력. 경로와 범위로 좁힌다 */
    memoryVersions(tenantId: string, storeId: string, path?: string, scope?: string): Promise<ReadonlyArray<MemoryVersion>>;
}
