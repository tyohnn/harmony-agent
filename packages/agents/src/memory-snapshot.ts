import type { SessionEvent } from "@os-playground/session";

import { isCompaction } from "./channel-session";
import { clipTokens, roughTokens } from "./channel-memory";
import { CHANNEL_INDEX_TOKENS, clipIndex, MEMORY_INDEX, MEMORY_FOLDER } from "./memory-folder";

/**
 * 시스템 프롬프트의 메모리를 세션을 열 때 고정하는 규칙(2026-11-17, `docs/decisions/2026-11-17-하모니가-프로젝트를-돌리고-대화의-주체는-사람-한-명이다.md`
 * 의 「브리핑과 프롬프트 캐시」).
 *
 * - 첫 턴(그리고 압축 뒤 첫 턴)에 메모리를 읽어 시스템 프롬프트에 붙일 글과 그때의 파일 버전을 `memory.loaded`(`fixed`)로 남긴다.
 * - 다음 턴은 그 글을 그대로 쓴다. 시스템 프롬프트가 같아야 프롬프트 캐시의 앞머리를 다시 읽는다.
 * - 그 뒤 바뀐 파일은 그 턴 입력 앞의 「바뀐 메모리」로 싣고 `memory.loaded`(`changed`)로 남긴다. 실은 버전은 아는 버전이 되어 다시 싣지 않는다.
 *
 * ⚠ 경로는 메모리 도구의 경로(`/memories/project/…`)다. 자리가 바뀌어도 경로가 같으면 같은 파일로 본다.
 * ⚠ 압축하면 SDK 가 앞선 턴을 줄이므로 고정한 글도 다시 읽는다. 압축으로 이미 캐시를 놓친 턴이라 시스템 프롬프트가 바뀌어도 잃는 것이 없다.
 */
export interface KnownMemory
{
    readonly path: string;
    readonly version: number;
}

export interface MemorySnapshot
{
    /** 시스템 프롬프트에 붙인 메모리의 글 */
    readonly text: string;
    /** 고정한 뒤 실은 바뀜까지 겹친 아는 버전 */
    readonly files: ReadonlyArray<KnownMemory>;
}

/** 지금 읽은 메모리 파일 하나. 경로는 메모리 도구의 경로이고 name · description 은 frontmatter 다 */
export interface CurrentMemoryFile extends KnownMemory
{
    readonly name?: string;
    readonly description?: string;
}

export interface MemoryChange extends CurrentMemoryFile
{
    readonly kind: "added" | "changed" | "removed";
}

/** 고정한 메모리. 고정한 적이 없거나 마지막 고정 뒤에 대화를 압축했으면 `undefined` 이고, 그 턴이 다시 고정한다 */
export const memorySnapshotOf = (events: ReadonlyArray<SessionEvent>): MemorySnapshot | undefined =>
{
    const at = events.reduce((found, event, index) => (event.kind === "memory.loaded" && event.mode === "fixed" ? index : found), -1);
    const fixed = events[at];

    if (fixed?.kind !== "memory.loaded" || events.slice(at + 1).some(isCompaction))
    {
        return undefined;
    }

    const known = new Map(fixed.files.map((file) => [file.path, file.version]));

    for (const event of events.slice(at + 1))
    {
        if (event.kind === "memory.loaded" && event.mode === "changed")
        {
            for (const file of event.files)
            {
                if (file.version === 0)
                {
                    known.delete(file.path);
                }
                else
                {
                    known.set(file.path, file.version);
                }
            }
        }
    }

    return { text: fixed.text, files: [...known].map(([path, version]) => ({ path, version })) };
};

/** 아는 버전과 견준 바뀐 파일. 지금 읽은 차례대로 고친 것 · 새 것을 두고, 사라진 것(버전 0)은 뒤에 둔다 */
export const memoryChanges = (known: ReadonlyArray<KnownMemory>, current: ReadonlyArray<CurrentMemoryFile>): ReadonlyArray<MemoryChange> =>
{
    const versions = new Map(known.map((file) => [file.path, file.version]));
    const now = new Set(current.map((file) => file.path));

    return [
        ...current.flatMap((file): ReadonlyArray<MemoryChange> =>
        {
            const before = versions.get(file.path);

            return before === file.version ? [] : [{ kind: before === undefined ? "added" : "changed", ...file }];
        }),
        ...known.filter((file) => !now.has(file.path)).map((file): MemoryChange => ({ kind: "removed", path: file.path, version: 0 })),
    ];
};

const isIndex = (path: string): boolean => path.endsWith(`/${MEMORY_INDEX.slice(MEMORY_FOLDER.length + 1)}`);

const MARK: Readonly<Record<MemoryChange["kind"], string>> = { added: "새 파일", changed: "고침", removed: "삭제" };

/**
 * 그 턴 입력 앞에 붙는 「바뀐 메모리」. MEMORY.md 는 늘 대화에 실리는 핵심이라 새 글을 싣고(`indexes`, 경로마다, 몫 `budget` 안에서 자른다),
 * 다른 파일은 경로 · 이름 · 설명만 싣는다. 바뀐 것이 없으면 빈 글이다.
 *
 * ⚠ 모델이 읽는 글이라 평서체로 쓴다. 브리핑처럼 프레임(`<memory-changes>`)으로 감싸 사람의 말과 가른다.
 */
export const composeMemoryChanges = (changes: ReadonlyArray<MemoryChange>, indexes: ReadonlyMap<string, string>, budget: number = CHANNEL_INDEX_TOKENS): string =>
{
    if (changes.length === 0)
    {
        return "";
    }

    const lines = changes.flatMap((change) =>
    {
        const label = [change.name, change.description].filter((part) => part !== undefined && part.trim() !== "").join(": ").replace(/\s*\n\s*/g, " ");
        const head = `- ${change.path}${label === "" ? "" : ` · ${label}`}(${MARK[change.kind]})`;
        const body = change.kind === "removed" || !isIndex(change.path) ? undefined : indexes.get(change.path);

        if (body === undefined)
        {
            return [head];
        }

        const clipped = clipIndex(body.trim());
        const kept = roughTokens(clipped.text) <= budget ? clipped.text : clipTokens(clipped.text, budget);
        const cut = clipped.clipped || kept.length < clipped.text.length;

        return [`${head}:`, kept === "" ? "(비었다)" : kept, ...(cut ? [`…(뒷부분은 줄였다. memory_view 로 ${change.path} 를 연다)`] : [])];
    });

    return [
        "<memory-changes>",
        "## 바뀐 메모리",
        "이 대화를 시작할 때 읽은 메모리 가운데 그 뒤에 바뀐 것이다. 앞서 읽은 내용보다 이것을 믿는다. 다른 파일의 본문은 mcp__os__memory_view 로 연다.",
        ...lines,
        "</memory-changes>",
    ].join("\n");
};
