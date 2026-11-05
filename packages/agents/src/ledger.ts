import type { RecordingEntry } from "@os-playground/session";

import type { Agent, AgentVersion } from "./definition";
import type { Memory, MemoryStore, MemoryVersion } from "./memory";
import type { Instance, Project, SessionRecord, Tenant } from "./store";

/**
 * 메모리 장부의 상태. 계약 테스트의 기준이자 커널 테스트의 장부다.
 *
 * ⚠ 밖으로 내주는 값은 늘 새 객체다. 받은 쪽이 고쳐도 장부가 바뀌지 않는다.
 * ⚠ 파일 장부는 이 장부에 갈고리(`LedgerHooks`)를 걸어 만든다. 바뀔 때마다 상태 전체를 저장하고, 사건만 따로 덧붙여 둔다.
 *    그래서 상태는 JSON 으로 그대로 옮길 수 있는 모양(객체와 배열)이다.
 */
export interface LedgerState
{
    tenants: Record<string, Tenant>;
    sessions: Record<string, SessionRecord>;
    projects: Record<string, Project>;
    agents: Record<string, Agent>;
    versions: Record<string, Array<AgentVersion>>;
    instances: Record<string, Instance>;
    memoryStores: Record<string, MemoryStore>;
    memories: Record<string, Record<string, Memory>>;
    memoryLog: Record<string, Array<MemoryVersion>>;
}

export interface LedgerHooks
{
    readonly save: (state: LedgerState) => void;
    readonly appendEvent: (sessionId: string, entry: RecordingEntry) => void;
    readonly readEvents: (sessionId: string) => ReadonlyArray<RecordingEntry>;
    readonly removeEvents: (sessionId: string) => void;
}

export const emptyLedger = (): LedgerState => ({ tenants: {}, sessions: {}, projects: {}, agents: {}, versions: {}, instances: {}, memoryStores: {}, memories: {}, memoryLog: {} });

/** 표에서 번호로 찾되 그 테넌트의 행만 돌려준다. 다른 테넌트의 행은 없는 것으로 답한다 */
export const ofTenant = <T extends { readonly tenantId: string }>(table: Record<string, T>, tenantId: string, id: string): T | undefined =>
{
    const found = table[id];

    return found?.tenantId === tenantId ? found : undefined;
};
