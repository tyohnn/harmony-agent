"use client";

import { useCallback, useState } from "react";

import { effectiveStatus, MEMORY_INDEX, memoryHealth, type SpaceScope } from "@os-playground/agents";
import { EmptyState } from "@os-playground/blocks/empty-state";
import { StatusBadge } from "@os-playground/blocks/status-badge";

import type { OpenFileView } from "@/app/(app)/_lib/loadFile";
import { FileView } from "@/components/drive/FileView";
import { useOpenFile } from "@/components/drive/useOpenFile";
import { memoryFilesOf } from "@/lib/memoryShown";
import type { DriveEntry } from "@/lib/driveApi";
import { useNowOnce } from "@/lib/useNow";

import { useRefresh } from "./useRefresh";
import { statusLabel } from "@/lib/memoryHealth";

import { MemoryContest } from "./MemoryContest";
import { MemoryHealthCard } from "./MemoryHealthCard";

/**
 * 채널의 「메모리」 탭(2026-11-06, 걷은 「요약」 탭의 자리). 그 채널 공간의 `memory/` 폴더를 본다. 핵심 메모리(`memory/MEMORY.md`)는 팀 코디네이터 · 코디네이터가
 * 메모리 도구로 고치고, 다른 메모리 파일은 그 채널의 에이전트가 frontmatter(이름 · 설명)를 달아 적는다. 판이 쌓이고 내력이 남는 것은 다른 파일과 같다.
 *
 * ⚠ 메모리는 사람이 만들지 않는다. 없으면 빈 화면만 서고, 있으면 다른 파일처럼 고칠 수 있다.
 * ⚠ 다른 메모리 파일은 목록에 이름과 설명으로 서고, 누르면 그 파일을 같은 칸에서 연다. 파일 이름은 frontmatter 의 이름이 없을 때만 쓴다.
 * ⚠ 파일마다 상태(충돌 · 낡음 · 폐기 · 보관)와 고정을 표시하고, 맨 위에 그 공간의 건강도와 제안을 둔다. 충돌이 있는 파일을 열면 두 주장과 고르기가
 *   파일 위에 선다(`MemoryContest`). 고르고 나면 목록을 다시 읽는다.
 * ⚠ 고른 메모리 파일은 주소에 둔다(`?file=memory/…`). 서버가 그 파일(없으면 핵심 메모리)을 읽어 `shown` 으로 넘긴다(`lib/memoryShown.ts`).
 * ⚠ **목록과 핵심 메모리의 글은 서버가 읽어 넘긴다**(`entries` · `index`, 채널의 `loadChannel`). 고치거나 충돌을 고르면 서버가 다시 그린다.
 * ⚠ `space` 는 부르는 쪽이 같은 공간이면 같은 객체를 넘긴다(`useMemo`). 새 객체를 넘기면 보던 판과 고치던 글이 처음으로 돌아간다.
 */
/** 목록의 이름. 핵심 메모리는 「핵심 메모리」, 나머지는 frontmatter 의 이름이고 없으면 `memory/` 와 확장자를 뗀 파일 이름이다 */
const labelOf = (entry: DriveEntry): string =>
    entry.path === MEMORY_INDEX ? "핵심 메모리" : entry.meta?.name ?? entry.path.slice("memory/".length).replace(/\.md$/u, "");

export function MemoryTab({ space, entries, index, shown: view }: {
    readonly space: SpaceScope;
    /** 서버가 읽은 그 채널 공간의 파일 목록 */
    readonly entries: ReadonlyArray<DriveEntry>;
    /** 핵심 메모리(`memory/MEMORY.md`)의 글 */
    readonly index?: string;
    /** 서버가 읽은, 이 탭에 서는 메모리 파일(`memoryShown`) */
    readonly shown?: OpenFileView;
})
{
    const files = memoryFilesOf(entries);
    // ⚠ 낡음과 건강도를 셈하는 때는 화면이 설 때 한 번 정한다. 그리는 동안 시계를 읽지 않는다
    const nowMs = useNowOnce();
    const [settled, setSettled] = useState(0);
    const reload = useRefresh();
    const openFile = useOpenFile();
    // ⚠ 충돌을 고르면 파일의 글이 바뀌므로 보던 칸을 새로 연다. 목록은 서버가 다시 그린다
    const settle = useCallback(() =>
    {
        setSettled((value) => value + 1);
        reload();
    }, [reload]);

    if (nowMs === 0)
    {
        return null;
    }

    const now = new Date(nowMs);

    if (files.length === 0)
    {
        return <EmptyState className="m-auto" title="아직 메모리가 없어요" />;
    }

    const others = files.filter((entry) => entry.path !== MEMORY_INDEX);
    const shown = view?.path ?? MEMORY_INDEX;
    const health = memoryHealth({ ...(index === undefined ? {} : { index }), files: others.map((entry) => ({ path: entry.path, updatedAt: entry.updatedAt, ...(entry.meta === undefined ? {} : { meta: entry.meta }) })) }, now);
    const contests = files.find((entry) => entry.path === shown)?.meta?.contested ?? [];

    return (
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5">
            <MemoryHealthCard health={health} />
            {others.length === 0 ? null : (
                <nav aria-label="메모리 파일" className="flex flex-col gap-1">
                    {files.map((entry) => (
                        <button
                            key={entry.path}
                            type="button"
                            aria-current={entry.path === shown ? "true" : undefined}
                            onClick={() => openFile({ path: entry.path })}
                            className="flex flex-col items-start rounded-md px-3 py-2 text-left hover:bg-muted aria-[current=true]:bg-muted"
                        >
                            <span className="flex items-center gap-2 text-sm font-medium">
                                {labelOf(entry)}
                                <MemoryMark entry={entry} now={now} />
                            </span>
                            {entry.meta?.description === undefined ? null : <span className="text-xs text-muted-foreground">{entry.meta.description}</span>}
                        </button>
                    ))}
                </nav>
            )}
            {contests.map((claim) => <MemoryContest key={claim.id} space={space} path={shown} claim={claim} onResolved={settle} />)}
            {view === undefined ? null : <FileView key={`${shown}:${settled}`} view={view} onView={(version) => openFile({ path: shown, ...(version === undefined ? {} : { version }) })} />}
        </div>
    );
}

/** 목록 한 줄의 상태 표시. 충돌은 경고, 폐기 · 보관 · 낡음은 옅게, 고정은 알림의 색이다 */
function MemoryMark({ entry, now }: { readonly entry: DriveEntry; readonly now: Date })
{
    if (entry.path === MEMORY_INDEX)
    {
        return null;
    }

    const status = effectiveStatus(entry.meta, entry.updatedAt, now);
    const label = statusLabel(status, entry.meta?.pinned === true);

    return label === undefined ? null : <StatusBadge tone={status === "contested" ? "warning" : status === "active" ? "info" : "neutral"} label={label} />;
}
