import type { RecordingEntry, RecordingHeader } from "@os-playground/session";

import type { Actor } from "./roster";

/**
 * 세션이 끝났다는 기록(2026-12-09, 뿌리 메시지마다이던 `ThreadClosure` 를 세션마다로 옮긴다). 에이전트가 `thread.done` 으로 끝내거나 사람이 「완료하기」를 누르면 선다.
 * DB 의 `os.session` 의 `closed_*` 칸과 짝이다(`20261209000000_session_task_closure.sql`, 결과의 길이는 `THREAD_RESULT_LIMIT` 와 같은 300자).
 */
export interface SessionClosure
{
    readonly at: string;
    /** 끝낸 이. 사람이거나 고용한 에이전트다. 끝낸 이의 줄이 지워졌으면 없다 */
    readonly by?: Actor;
    /** 결과 한두 줄. 사람이 「완료하기」를 눌렀으면 빈 글이다 */
    readonly result: string;
}

export interface SessionRecord
{
    readonly id: string;
    readonly tenantId: string;
    /** 녹화와 같은 머리. 첫 메시지 · 모델 · 연 시각 · SDK 버전 · 실물인지 재생인지 */
    readonly header: RecordingHeader;
    readonly title?: string;
    readonly archived: boolean;
    readonly pinned: boolean;
    readonly projectId?: string;
    readonly instanceId?: string;
    readonly agentId?: string;
    readonly agentVersion?: number;
    /** 채널 스레드의 세션이면 그 스레드의 뿌리 메시지. 세션은 (스레드, 고용한 에이전트)마다 하나다. ⚠ 뿌리 메시지 층을 걷는 중이다(2026-12-09): 작업은 `taskId`, 끝남은 `closure` 로 옮긴다 */
    readonly threadId?: string;
    /** 작업의 세션이면 그 작업. 같은 프로젝트의 작업이고, 세션은 (작업, 고용한 에이전트)마다 하나다(INV-AGENT-02) */
    readonly taskId?: string;
    /** 끝난 세션이면 그 기록 */
    readonly closure?: SessionClosure;
    /**
     * 세션이 실행된 환경(Managed Agents 의 `environment_id`). 고용한 에이전트가 연 세션은 그 고용한 에이전트의 환경을, 고용한 에이전트 없는 세션은 실행 주체의
     * 기본 환경을 적는다(실행 주체가 없으면 적지 않는다).
     * 13단계 전에 연 세션은 마이그레이션이 기본 환경으로 채웠고, 파일 DB 의 옛 줄에는 없다
     */
    readonly environmentId?: string;
    /** 세션을 연 사람(12단계). 사람 없이 연 세션(스케줄러 · 웹훅 · 앱 이벤트)과 12단계 전의 세션에는 없다 */
    readonly openedBy?: string;
    readonly createdAt: string;
    readonly updatedAt: string;
}

export type NewSession = Omit<SessionRecord, "archived" | "pinned" | "updatedAt" | "closure"> & { readonly pinned?: boolean };

/** 세션이 작업을 가리키게 한 결과. 이미 작업을 가리키거나 그 작업에 같은 에이전트의 세션이 있으면 `taken`, 세션 · 작업이 그 조직에 없거나 프로젝트가 다르면 `missing` 이다 */
export type SessionTaskOutcome = "set" | "taken" | "missing";

export interface SessionPatch
{
    readonly title?: string;
    readonly archived?: boolean;
    readonly pinned?: boolean;
}

/**
 * Store 포트 가운데 세션과 그 이벤트. 이벤트는 덧붙이기만 하고, 턴은 덧붙인 순서다. `Store` 가 이 포트를 함께 든다.
 */
export interface SessionRecordStore
{
    createSession(session: NewSession): Promise<SessionRecord>;
    getSession(tenantId: string, id: string): Promise<SessionRecord | undefined>;
    /** `threadIds` 를 주면 그 스레드들의 세션만, `taskIds` 를 주면 그 작업들의 세션만 돌려준다 */
    listSessions(
        tenantId: string,
        filter?: {
            readonly projectId?: string;
            readonly archived?: boolean;
            readonly instanceId?: string;
            readonly threadIds?: ReadonlyArray<string>;
            readonly taskIds?: ReadonlyArray<string>;
        },
    ): Promise<ReadonlyArray<SessionRecord>>;
    updateSession(tenantId: string, id: string, patch: SessionPatch, now: string): Promise<SessionRecord | undefined>;
    deleteSession(tenantId: string, id: string): Promise<boolean>;
    /**
     * 세션을 끝남으로 적는다. 이미 끝났으면 이번 기록으로 바꾼다. 그 조직에 없는 세션이거나 조직 밖의 끝낸 이면 `undefined` 다. 고친 때(`updatedAt`)는 건드리지 않는다
     */
    closeSession(tenantId: string, id: string, closure: Required<SessionClosure>): Promise<SessionRecord | undefined>;
    /** 끝난 세션을 다시 연다(끝남을 지운다). 끝나 있지 않았거나 그 조직에 없으면 `false` 다 */
    reopenSession(tenantId: string, id: string): Promise<boolean>;
    /** 아직 작업을 가리키지 않는 세션이 그 작업을 가리키게 한다. 함께 불러도 (작업, 에이전트)마다 하나만 선다 */
    setSessionTask(tenantId: string, id: string, taskId: string): Promise<SessionTaskOutcome>;
    appendEvent(sessionId: string, entry: RecordingEntry, now: string): Promise<void>;
    /** 그 세션의 이벤트. `from` 을 주면 그 차례(0부터)부터 읽는다. 다른 인스턴스가 덧붙인 이벤트를 이어 읽을 때 쓴다 */
    readEvents(sessionId: string, from?: number): Promise<ReadonlyArray<RecordingEntry>>;
}
