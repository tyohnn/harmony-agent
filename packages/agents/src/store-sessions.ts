import type { RecordingEntry, RecordingHeader } from "@os-playground/session";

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
    /** 채널 스레드의 세션이면 그 스레드의 뿌리 메시지. 세션은 (스레드, 고용한 에이전트)마다 하나다 */
    readonly threadId?: string;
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

export type NewSession = Omit<SessionRecord, "archived" | "pinned" | "updatedAt"> & { readonly pinned?: boolean };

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
    /** `threadIds` 를 주면 그 스레드들의 세션만 돌려준다 */
    listSessions(
        tenantId: string,
        filter?: { readonly projectId?: string; readonly archived?: boolean; readonly instanceId?: string; readonly threadIds?: ReadonlyArray<string> },
    ): Promise<ReadonlyArray<SessionRecord>>;
    updateSession(tenantId: string, id: string, patch: SessionPatch, now: string): Promise<SessionRecord | undefined>;
    deleteSession(tenantId: string, id: string): Promise<boolean>;
    appendEvent(sessionId: string, entry: RecordingEntry, now: string): Promise<void>;
    /** 그 세션의 이벤트. `from` 을 주면 그 차례(0부터)부터 읽는다. 다른 인스턴스가 덧붙인 이벤트를 이어 읽을 때 쓴다 */
    readEvents(sessionId: string, from?: number): Promise<ReadonlyArray<RecordingEntry>>;
}
