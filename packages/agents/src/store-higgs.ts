/**
 * Higgs(프로젝트 공간의 드라이브)의 포트. 커널의 드라이브 맞추기(`packages/kernel/src/higgs-drive.ts` · `higgs-seat.ts`)가 이 모양으로 부르고,
 * `@os-playground/higgs` 가 구현하며, 앱이 그 구현을 커널에 넣는다(`installHiggs`). 저장의 포트들(`store-*.ts`)과 같은 자리다.
 *
 * ⚠ 드라이브는 이름 하나다. 누가 그 드라이브를 읽고 쓰는지는 커널이 os 의 공간 권한으로 정하고, 구현은 받은 이름을 믿는다.
 * ⚠ **세션의 `token` 은 서버 밖으로 나가지 않는다.** 실행기의 환경 · 명세 · 녹화 · 이벤트 · 서버 기록에 싣지 않는다.
 */

export type HiggsAccessLevel = "read" | "read_write";

export interface HiggsAuthor
{
    /** 버전에 남길 쓴 이(`agent:<번호>` · `person:<번호>`) */
    readonly actor: string;
    /** 그 쓴 이가 누구를 대신했는가 */
    readonly onBehalfOf?: string;
}

export interface HiggsChunk
{
    readonly hash: string;
    readonly size: number;
}

/** 파일 하나. `hash` 는 파일 전체의 SHA-256 이다 */
export interface HiggsFile
{
    readonly path: string;
    readonly hash: string;
    readonly size: number;
    readonly chunks: ReadonlyArray<HiggsChunk>;
}

export type HiggsChange =
    | { readonly op: "put"; readonly path: string; readonly hash: string; readonly size: number; readonly chunks: ReadonlyArray<HiggsChunk> }
    | { readonly op: "delete"; readonly path: string };

export interface HiggsConflict
{
    readonly path: string;
    readonly kind: "content" | "delete_modify" | "path";
}

/**
 * commit 의 결과. `requested`(보호 경로의 제안)는 걷은 서버의 것이라 지금은 만들지 않지만, 커널의 분기가 남아 있어 모양은 둔다.
 */
export type HiggsOutcome =
    | { readonly outcome: "committed"; readonly commit: string }
    | { readonly outcome: "unchanged"; readonly head: string }
    | { readonly outcome: "conflicted"; readonly head: string; readonly mine: string; readonly conflicts: ReadonlyArray<HiggsConflict> }
    | { readonly outcome: "requested"; readonly request: string; readonly protected: ReadonlyArray<string> };

/** 열린 세션. `token` 은 세션의 번호이고 commit 을 한 번만 받는 데 쓴다 */
export interface HiggsSession
{
    readonly drive: string;
    readonly base: string;
    readonly access: HiggsAccessLevel;
    /** 받는 조각의 위 끝 */
    readonly chunkMax: number;
    readonly token: string;
}

export interface HiggsOpen
{
    readonly drive: string;
    readonly access: HiggsAccessLevel;
    readonly author: HiggsAuthor;
    /** 지난 commit 에 연다. main 에서 닿지 않으면 세션을 열지 않는다 */
    readonly base?: string;
    /** 걷은 서버의 토큰 수명. 세션이 서버 안에만 있어 지금은 쓰지 않는다 */
    readonly ttlMs?: number;
}

/** 드라이브를 다루지 못했다(저장소 오류 · 읽기 세션의 commit · 두 번째 commit). 드라이브를 맞추지 못한 것으로 알리고 턴은 그대로 간다 */
export class HiggsUnavailable extends Error
{
    constructor(message: string)
    {
        super(message);
        this.name = "HiggsUnavailable";
    }
}

export interface HiggsSpaces
{
    /** 세션을 연다. 드라이브가 처음이면 빈 main 을 세운다. 지난 commit(`base`)이 main 에서 닿지 않으면 `undefined` 다 */
    open(input: HiggsOpen): Promise<HiggsSession | undefined>;
    /** 세션의 base 에서 본 파일들 */
    tree(session: HiggsSession): Promise<ReadonlyArray<HiggsFile>>;
    /** 파일의 바이트. 조각과 파일의 해시를 확인한다 */
    read(session: HiggsSession, file: HiggsFile): Promise<Uint8Array>;
    /** 바이트를 조각으로 저장하고 그 `put` 변경을 만든다 */
    put(session: HiggsSession, path: string, bytes: Uint8Array): Promise<HiggsChange>;
    /** 변경을 commit 한다. 세션 하나에 commit 하나다 */
    commit(session: HiggsSession, changes: ReadonlyArray<HiggsChange>, message: string): Promise<HiggsOutcome>;
}
