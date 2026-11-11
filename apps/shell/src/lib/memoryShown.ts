import { isMemoryFile, MEMORY_INDEX } from "@os-playground/agents";

/**
 * 채널의 「메모리」 탭에 서는 파일(2026-11-06). 주소가 메모리 파일을 가리키면(`?file=memory/…`) 그 파일이고, 아니면 핵심 메모리(`memory/MEMORY.md`),
 * 그것도 없으면 다른 메모리 파일 가운데 첫째다. 메모리 파일이 하나도 없으면 없다.
 *
 * ⚠ 공유받은 파일은 메모리로 치지 않는다. 그 채널의 에이전트가 적은 것만 메모리다.
 */
interface Entry
{
    readonly path: string;
    readonly shared?: unknown;
}

export const memoryFilesOf = <E extends Entry>(entries: ReadonlyArray<E>): ReadonlyArray<E> =>
    entries.filter((entry) => entry.shared === undefined && (entry.path === MEMORY_INDEX || isMemoryFile(entry.path)));

export const isMemoryEntryPath = (path: string): boolean => path === MEMORY_INDEX || isMemoryFile(path);

export const memoryShown = (entries: ReadonlyArray<Entry>, opened?: string): string | undefined =>
{
    const files = memoryFilesOf(entries);

    if (opened !== undefined && files.some((entry) => entry.path === opened))
    {
        return opened;
    }

    return files.some((entry) => entry.path === MEMORY_INDEX) ? MEMORY_INDEX : files[0]?.path;
};
