import type { HiggsChunk } from "./types";

/**
 * Higgs 의 저장 포트. 조각 · commit · head 셋이다(`20261126001000_higgs_schema.sql`). 메모리 구현(`memory-store.ts`)과
 * Postgres 구현(`postgres-store.ts`)을 계약 한 벌(`contract.ts`)이 함께 잰다.
 *
 * ⚠ 조각과 commit 은 이름이 곧 내용의 해시라 한 번 넣으면 바뀌지 않는다. 같은 이름을 다시 넣어도 처음 것이 남는다.
 * ⚠ head 는 비교 후 교체로만 옮긴다(`moveHead`). 두 commit 이 같은 head 를 보고 옮기려 하면 하나만 이긴다.
 */

/** commit 이 든 파일 하나. 경로는 `files` 의 키다 */
export interface HiggsEntry
{
    readonly hash: string;
    readonly size: number;
    readonly chunks: ReadonlyArray<HiggsChunk>;
}

export interface HiggsCommit
{
    readonly id: string;
    readonly drive: string;
    readonly parents: ReadonlyArray<string>;
    /** 경로 → 파일. 경로는 `/` 로 시작한다 */
    readonly files: Readonly<Record<string, HiggsEntry>>;
    readonly author: string;
    readonly onBehalfOf?: string;
    readonly message: string;
    /** 이 commit 을 만든 세션. 합치며 만든 commit 은 없다 */
    readonly session?: string;
    readonly createdAt: string;
}

/** commit 을 넣은 결과. 같은 세션이 이미 commit 을 넣었으면 `session_used` 다 */
export type PutCommit = "stored" | "session_used";

export interface HiggsStore
{
    /** 조각을 넣는다. 이미 있는 조각은 그대로 둔다 */
    putChunks(chunks: ReadonlyArray<{ readonly hash: string; readonly bytes: Uint8Array }>): Promise<void>;
    chunk(hash: string): Promise<Uint8Array | undefined>;
    /** commit 을 넣는다. 이미 있는 이름은 그대로 둔다 */
    putCommit(commit: HiggsCommit): Promise<PutCommit>;
    commit(id: string): Promise<HiggsCommit | undefined>;
    head(drive: string): Promise<string | undefined>;
    /** head 가 `expected` 일 때만 `next` 로 옮긴다. `expected` 가 없으면 드라이브가 처음일 때만 세운다 */
    moveHead(drive: string, expected: string | undefined, next: string, at: string): Promise<boolean>;
    /** `ancestor` 가 `of` 이거나 그 부모를 따라 닿는 commit 인가. 합친 commit 은 두 부모를 모두 본다 */
    reaches(of: string, ancestor: string): Promise<boolean>;
}
