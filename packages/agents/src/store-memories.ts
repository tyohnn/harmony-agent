import type { Memory, MemoryActor, MemoryStore, MemoryVersion } from "./memory";

/**
 * Store 포트 가운데 메모리 저장소와 기억 · 버전의 내력. `Store` 가 이 포트를 함께 든다.
 */
export interface MemoryLedgerStore
{
    createMemoryStore(tenantId: string, store: { readonly id: string; readonly name: string; readonly description?: string; readonly createdAt: string }): Promise<MemoryStore>;
    getMemoryStore(tenantId: string, id: string): Promise<MemoryStore | undefined>;
    /**
     * 저장소의 기억. 범위(12b, `org` · `team:<번호>` · `project:<번호>` · `person:<사람 번호>`)를 주면 그 범위만, 주지 않으면 모든 범위를
     * 범위 · 경로 차례로 준다. 범위 없이 적은 지난 기억은 조직 공개(`org`)로 읽힌다
     */
    listMemories(tenantId: string, storeId: string, scope?: string): Promise<ReadonlyArray<Memory>>;
    /**
     * 쓰거나(`content`) 삭제한다(`null`). 바뀐 것이 없으면 버전을 쌓지 않고 `undefined` 를 돌려준다. 같은 경로라도 범위가 다르면 다른 기억이고,
     * 범위를 주지 않으면 조직 공개다
     */
    writeMemory(
        tenantId: string,
        storeId: string,
        change: { readonly id: string; readonly path: string; readonly content: string | null; readonly actor: MemoryActor; readonly now: string; readonly scope?: string },
    ): Promise<MemoryVersion | undefined>;
    /** 버전의 내력. 경로와 범위로 좁힌다 */
    memoryVersions(tenantId: string, storeId: string, path?: string, scope?: string): Promise<ReadonlyArray<MemoryVersion>>;
}
