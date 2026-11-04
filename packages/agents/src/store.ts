import type { RecordingEntry, RecordingHeader } from "@os-playground/session";

import type { Agent, AgentConfig, AgentVersion } from "./definition";
import type { Memory, MemoryActor, MemoryStore, MemoryVersion } from "./memory";

/**
 * 장부의 포트. 커널이 세션 · 사건 · 프로젝트 · 정의 · 인스턴스 · 메모리를 읽고 쓰는 연산이다.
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

export interface Project
{
    readonly id: string;
    readonly tenantId: string;
    readonly name: string;
    readonly createdAt: string;
    readonly pinned: boolean;
    readonly messages: ReadonlyArray<ProjectMessage>;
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

    createProject(tenantId: string, project: { readonly id: string; readonly name: string; readonly createdAt: string; readonly pinned: boolean }): Promise<Project>;
    getProject(tenantId: string, id: string): Promise<Project | undefined>;
    listProjects(tenantId: string): Promise<ReadonlyArray<Project>>;
    updateProject(tenantId: string, id: string, patch: { readonly name?: string; readonly pinned?: boolean }): Promise<Project | undefined>;
    addProjectMessage(tenantId: string, projectId: string, message: ProjectMessage): Promise<Project | undefined>;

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
