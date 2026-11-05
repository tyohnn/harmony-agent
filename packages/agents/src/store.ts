import type { RecordingEntry, RecordingHeader } from "@os-playground/session";

import type { Agent, AgentConfig, AgentVersion } from "./definition";
import type { DriveEntry, DriveFile, DriveSpace, FileAuthor, FileVersion, SpaceScope } from "./drive";
import type { Memory, MemoryActor, MemoryStore, MemoryVersion } from "./memory";
import type { Actor, Member, ProjectStaffing, Team } from "./team";

/**
 * 장부의 포트. 커널이 세션 · 사건 · 프로젝트 · 정의 · 인스턴스 · 메모리, 그리고 조직의 사람 · 팀 · 드라이브를 읽고 쓰는 연산이다.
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
 * 프로젝트. 스레드 여럿과 코디네이터에게 한 말에, 10단계부터 참여한 팀 · 연 팀 · 진행 담당 · 따로 초대한 이가 붙는다.
 *
 * ⚠ 9단계까지 만든 프로젝트는 참여한 팀과 초대한 이가 비어 있고 연 팀과 진행 담당이 없다. 그대로 읽히고 그대로 돈다.
 */
export interface Project extends ProjectStaffing
{
    readonly id: string;
    readonly tenantId: string;
    readonly name: string;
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
    /** 참여한 팀. 차례대로 선다. 비우면 팀 없는 프로젝트다 */
    readonly teamIds?: ReadonlyArray<string>;
    /** 연 팀. 참여한 팀 가운데 하나여야 한다 */
    readonly originTeamId?: string;
    readonly coordinator?: Actor;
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
    /** 일정 실행. 8단계(깨우기)에서 돈다 */
    readonly schedule?: { readonly type: "cron"; readonly expression: string; readonly timezone: string };
    readonly name: string;
    /** 인스턴스의 홈 폴더. 세션마다 새로 펼치지 않고 같은 폴더에서 일한다 */
    readonly home: string;
    readonly memoryStoreId: string;
    readonly hiredAt: string;
}

export interface Store
{
    readonly kind: "memory" | "file" | "postgres";
    ensureTenant(tenant: Tenant): Promise<void>;

    createSession(session: NewSession): Promise<SessionRecord>;
    getSession(tenantId: string, id: string): Promise<SessionRecord | undefined>;
    listSessions(tenantId: string, filter?: { readonly projectId?: string; readonly archived?: boolean; readonly instanceId?: string }): Promise<ReadonlyArray<SessionRecord>>;
    updateSession(tenantId: string, id: string, patch: SessionPatch, now: string): Promise<SessionRecord | undefined>;
    deleteSession(tenantId: string, id: string): Promise<boolean>;
    appendEvent(sessionId: string, entry: RecordingEntry, now: string): Promise<void>;
    readEvents(sessionId: string): Promise<ReadonlyArray<RecordingEntry>>;

    /** 다른 테넌트의 팀이나 조직 밖의 진행 담당을 적었거나, 연 팀이 참여한 팀에 없으면 열지 않고 `undefined` 를 돌려준다 */
    createProject(tenantId: string, project: NewProject): Promise<Project | undefined>;
    getProject(tenantId: string, id: string): Promise<Project | undefined>;
    listProjects(tenantId: string): Promise<ReadonlyArray<Project>>;
    updateProject(tenantId: string, id: string, patch: { readonly name?: string; readonly pinned?: boolean }): Promise<Project | undefined>;
    addProjectMessage(tenantId: string, projectId: string, message: ProjectMessage): Promise<Project | undefined>;
    /** 조직의 사람이나 에이전트를 따로 초대한다. 이미 초대했으면 그대로 둔다. 조직 밖의 이는 `undefined` 다 */
    inviteToProject(tenantId: string, projectId: string, invitee: Actor, now: string): Promise<Project | undefined>;
    /** 진행 담당을 바꾸거나 비운다(`null`). 조직 밖의 이는 `undefined` 다. 참여한 이 가운데서 고르는 일은 커널이 판정한다 */
    setProjectCoordinator(tenantId: string, projectId: string, coordinator: Actor | null): Promise<Project | undefined>;

    /** 조직의 사람을 세운다. 이미 있으면 역할과 이름을 바꾼다 */
    ensureMember(tenantId: string, member: Omit<Member, "tenantId">): Promise<Member>;
    listMembers(tenantId: string): Promise<ReadonlyArray<Member>>;

    createTeam(tenantId: string, team: { readonly id: string; readonly name: string; readonly createdAt: string }): Promise<Team>;
    getTeam(tenantId: string, id: string): Promise<Team | undefined>;
    listTeams(tenantId: string): Promise<ReadonlyArray<Team>>;
    /** 조직의 사람이나 고용한 에이전트를 팀원으로 더한다. 이미 팀원이면 그대로 둔다. 없는 팀이나 조직 밖의 이는 `undefined` 다 */
    addTeamMember(tenantId: string, teamId: string, member: Actor, now: string): Promise<Team | undefined>;
    /** 팀원을 뺀다. 팀장이었으면 팀장 자리가 빈다 */
    removeTeamMember(tenantId: string, teamId: string, member: Actor): Promise<Team | undefined>;
    /** 팀장을 정하거나 비운다(`null`). 그 팀의 에이전트 팀원이 아니면 `undefined` 다 */
    setTeamLead(tenantId: string, teamId: string, instanceId: string | null): Promise<Team | undefined>;

    /** 그 범위의 공간을 세운다. 이미 있으면 있던 공간을 돌려준다. 그 테넌트에 없는 팀이나 프로젝트면 `undefined` 다 */
    ensureSpace(tenantId: string, space: { readonly id: string; readonly scope: SpaceScope; readonly createdAt: string }): Promise<DriveSpace | undefined>;
    getSpace(tenantId: string, scope: SpaceScope): Promise<DriveSpace | undefined>;
    /** 공간의 지금 파일. 경로 차례이고 내용은 싣지 않는다 */
    listDriveFiles(tenantId: string, spaceId: string): Promise<ReadonlyArray<DriveEntry>>;
    readDriveFile(tenantId: string, spaceId: string, path: string): Promise<DriveFile | undefined>;
    /**
     * 쓰거나(`content`) 지운다(`null`). 판 번호가 하나 오른 판을 돌려준다. 바뀐 것이 없으면 `unchanged`, 기준 판(`baseVersion`,
     * 처음 쓰는 파일은 0)이 지금 판과 다르면 같은 내용이어도 `conflict`, 그 테넌트에 없는 공간이면 `undefined` 다.
     */
    writeDriveFile(
        tenantId: string,
        spaceId: string,
        change: { readonly id: string; readonly path: string; readonly content: string | null; readonly author: FileAuthor; readonly now: string; readonly baseVersion?: number },
    ): Promise<FileVersion | "unchanged" | "conflict" | undefined>;
    driveFileVersions(tenantId: string, spaceId: string, path: string): Promise<ReadonlyArray<FileVersion>>;

    createAgent(tenantId: string, agent: { readonly id: string; readonly config: AgentConfig; readonly now: string }): Promise<Agent>;
    /** 바꾸면 새 버전을, 바뀐 것이 없으면 지금을, 버전이 어긋나면 `conflict` 를 돌려준다 */
    updateAgent(tenantId: string, id: string, config: AgentConfig, now: string, expectedVersion?: number): Promise<Agent | "conflict" | undefined>;
    getAgent(tenantId: string, id: string): Promise<Agent | undefined>;
    getAgentVersion(tenantId: string, id: string, version: number): Promise<AgentVersion | undefined>;
    listAgents(tenantId: string): Promise<ReadonlyArray<Agent>>;
    listAgentVersions(tenantId: string, id: string): Promise<ReadonlyArray<AgentVersion>>;

    hire(tenantId: string, instance: Omit<Instance, "tenantId">): Promise<Instance | undefined>;
    getInstance(tenantId: string, id: string): Promise<Instance | undefined>;
    listInstances(tenantId: string, agentId?: string): Promise<ReadonlyArray<Instance>>;

    createMemoryStore(tenantId: string, store: { readonly id: string; readonly name: string; readonly description?: string; readonly createdAt: string }): Promise<MemoryStore>;
    getMemoryStore(tenantId: string, id: string): Promise<MemoryStore | undefined>;
    listMemories(tenantId: string, storeId: string): Promise<ReadonlyArray<Memory>>;
    /** 쓰거나(`content`) 지운다(`null`). 바뀐 것이 없으면 판을 쌓지 않고 `undefined` 를 돌려준다 */
    writeMemory(tenantId: string, storeId: string, change: { readonly id: string; readonly path: string; readonly content: string | null; readonly actor: MemoryActor; readonly now: string }): Promise<MemoryVersion | undefined>;
    memoryVersions(tenantId: string, storeId: string, path?: string): Promise<ReadonlyArray<MemoryVersion>>;
}
