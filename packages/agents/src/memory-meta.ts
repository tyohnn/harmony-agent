/**
 * 메모리 파일의 머리(2026-11-06, `docs/decisions/2026-11-06-메모리는-날것을-쌓고-백그라운드에서-정리한다.md`). 드라이브 파일 줄의 `meta` 칸에 담는다.
 *
 * | 칸 | 어디서 오는가 | 무엇 |
 * |---|---|---|
 * | `name` · `description` | 파일의 frontmatter | 목록에 서는 이름과 언제 읽을지 한 줄 |
 * | `type` | frontmatter | `entity` · `decision` · `project` · `reference` · `feedback`. Living Brain 의 버킷 대신 위계와 이 칸이 갈래를 맡는다 |
 * | `status` | frontmatter | `active` · `contested` · `stale` · `deprecated` · `archived`. 사람이나 정리기가 적는다 |
 * | `pinned` | frontmatter | 고정한 것. 프롬프트 인덱스의 맨 앞에 서고 낡음 처리하지 않는다 |
 * | `lastReferencedAt` | 커널(장부에만) | 에이전트가 그 파일을 실제로 연 때. 목록에 실리거나 검색에 걸린 것으로는 오르지 않는다 |
 * | `contested` | 정리기(장부에만) | 새로 배운 것과 적힌 것이 맞지 않은 자리. 사람이 고를 때까지 남는다 |
 * | `proposal` | 정리기(장부에만) | 에이전트 공간에 쓰려던 글이 소유자의 승인을 기다리는 제안 파일(`memory/.proposed/…`)의 표시. 어디에 쓰려던 것인지 담는다 |
 *
 * ⚠ **장부에만 있는 두 칸은 새 판을 써도 이어진다**(`nextMeta`). frontmatter 를 읽어 meta 를 새로 적을 때 지난 줄의 두 칸을 옮긴다. 판이 오를 때마다
 *    읽은 때나 충돌이 사라지면 낡음 판정과 사람의 고르기가 흔들린다. 충돌을 걷는 길은 사람이 고르는 것(`settleContest`) 하나다.
 */
export const MEMORY_TYPES = ["entity", "decision", "project", "reference", "feedback"] as const;

export type MemoryType = (typeof MEMORY_TYPES)[number];

export const MEMORY_STATUSES = ["active", "contested", "stale", "deprecated", "archived"] as const;

export type MemoryStatus = (typeof MEMORY_STATUSES)[number];

/** 새로 배운 것과 적힌 것이 맞지 않은 자리 하나. 두 주장과 출처를 다 남긴다 */
export interface ContestedClaim
{
    readonly id: string;
    /** 새로 배운 주장 */
    readonly claim: string;
    /** 지금 파일에 적힌, 맞지 않는 주장 */
    readonly existing: string;
    /** 새 주장을 낸 capture */
    readonly captureId: string;
    /** 새 주장을 받아들인 판의 내용을 둔 파일(같은 공간의 `memory/.contested/…`) */
    readonly proposal: string;
    readonly at: string;
}

/** 에이전트 공간에 쓰려는 정리의 제안 하나. 제안 파일(`memory/.proposed/…`)의 meta 에 담고, 조직 소유자가 받아들이면 `target` 에 쓴다 */
export interface ProposedWrite
{
    readonly id: string;
    /** 받아들이면 쓸 파일(공간 안의 `memory/…`) */
    readonly target: string;
    /** 제안을 만들 때 그 파일의 판. 없던 파일이면 0 이다. 받아들일 때 이 판이 그대로여야 쓴다 */
    readonly baseVersion: number;
    /** 이 제안을 낸 capture */
    readonly captureId: string;
    readonly at: string;
}

export interface MemoryMeta
{
    readonly name?: string;
    readonly description?: string;
    readonly type?: MemoryType;
    readonly status?: MemoryStatus;
    readonly pinned?: boolean;
    readonly lastReferencedAt?: string;
    readonly contested?: ReadonlyArray<ContestedClaim>;
    readonly proposal?: ProposedWrite;
}

const isType = (value: string): value is MemoryType => (MEMORY_TYPES as ReadonlyArray<string>).includes(value);

const isStatus = (value: string): value is MemoryStatus => (MEMORY_STATUSES as ReadonlyArray<string>).includes(value);

/** frontmatter 의 한 줄 값들에서 메모리의 칸을 고른다. 모르는 값은 버린다 */
export const metaOfFields = (fields: ReadonlyMap<string, string>): MemoryMeta =>
{
    const name = fields.get("name");
    const description = fields.get("description");
    const type = fields.get("type")?.toLowerCase();
    const status = fields.get("status")?.toLowerCase();
    const pinned = fields.get("pinned")?.toLowerCase();

    return {
        ...(name === undefined || name === "" ? {} : { name }),
        ...(description === undefined || description === "" ? {} : { description }),
        ...(type !== undefined && isType(type) ? { type } : {}),
        ...(status !== undefined && isStatus(status) ? { status } : {}),
        ...(pinned === "true" || pinned === "yes" ? { pinned: true } : {}),
    };
};

/** 새 판의 meta. frontmatter 에서 읽은 것에 지난 줄의 장부 칸(읽은 때 · 충돌)을 옮긴다 */
export const nextMeta = (previous: MemoryMeta | undefined, written: MemoryMeta): MemoryMeta => ({
    ...written,
    ...(previous?.lastReferencedAt === undefined ? {} : { lastReferencedAt: previous.lastReferencedAt }),
    ...(previous?.contested === undefined || previous.contested.length === 0 ? {} : { contested: previous.contested }),
    ...(previous?.proposal === undefined ? {} : { proposal: previous.proposal }),
});

/** 에이전트가 그 파일을 실제로 열었다. 읽은 때만 바꾼다 */
export const touchedMeta = (meta: MemoryMeta | undefined, at: string): MemoryMeta => ({ ...meta, lastReferencedAt: at });

/** 충돌 하나를 걷은 meta. 남은 충돌이 없으면 칸을 비운다 */
export const settleContest = (meta: MemoryMeta | undefined, contestId: string): MemoryMeta =>
{
    const { contested, ...rest } = meta ?? {};
    const left = (contested ?? []).filter((each) => each.id !== contestId);

    return left.length === 0 ? rest : { ...rest, contested: left };
};

/** 오래 읽히지 않으면 낡은 것이다. 읽은 때가 없으면 고친 때로 잰다 */
export const STALE_DAYS = 90;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 지금의 상태. 충돌이 남았으면 `contested`, 사람이나 정리기가 적은 상태가 있으면 그것, 고정한 것은 `active`, 오래 읽히지 않았으면 `stale` 이다.
 *
 * ⚠ `stale` 은 장부에 적지 않고 읽을 때 셈한다. 다시 읽으면 바로 `active` 로 돌아온다.
 */
export const effectiveStatus = (meta: MemoryMeta | undefined, updatedAt: string, now: Date): MemoryStatus =>
{
    if ((meta?.contested?.length ?? 0) > 0)
    {
        return "contested";
    }

    if (meta?.status !== undefined && meta.status !== "active")
    {
        return meta.status;
    }

    if (meta?.pinned === true)
    {
        return "active";
    }

    const last = Math.max(Date.parse(meta?.lastReferencedAt ?? "") || 0, Date.parse(updatedAt) || 0);

    return now.getTime() - last > STALE_DAYS * DAY_MS ? "stale" : "active";
};

/** 목록에서 숨기는 상태. 폐기한 것과 보관한 것이다 */
export const hiddenStatus = (status: MemoryStatus): boolean => status === "deprecated" || status === "archived";
