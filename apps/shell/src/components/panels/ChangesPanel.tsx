"use client";

import { useEffect, useMemo, useRef } from "react";

import { DiffView } from "@os-playground/ui/blocks/diff-view";
import type { ChangedFile } from "@os-playground/session";

import { parsePatch } from "@/lib/diff";

/**
 * 변경 사항. 에이전트가 차례 끝에 드라이브에 새 판으로 올린 파일을 기준 판과 견준 패치로 파일마다 그린다.
 *
 * ⚠ 바뀐 파일 카드의 줄을 누르면 그 파일로 굴러간다.
 */
export function ChangesPanel({ files, patch, focus }: { readonly files: ReadonlyArray<ChangedFile>; readonly patch: string; readonly focus: string | null })
{
    const parsed = useMemo(() => parsePatch(patch), [patch]);
    const area = useRef<HTMLDivElement>(null);

    useEffect(() =>
    {
        if (focus !== null)
        {
            area.current?.querySelector(`[data-path="${CSS.escape(focus)}"]`)?.scrollIntoView({ block: "start" });
        }
    }, [focus]);

    if (files.length === 0)
    {
        return <p className="p-4 text-[length:var(--ui-text-sm)] text-muted-foreground">에이전트가 드라이브에서 고친 파일이 아직 없어요.</p>;
    }

    return (
        <div ref={area} className="flex flex-col gap-4 p-3">
            {parsed.map((file) =>
            {
                const counted = files.find((candidate) => candidate.path === file.path);

                return (
                    <section key={file.path} data-path={file.path} className="overflow-hidden rounded-lg border border-border">
                        <header className="flex items-center gap-2 border-b border-border bg-muted/40 px-3 py-2 font-mono text-[length:var(--ui-text-xs)]">
                            <span className="truncate">{file.path}</span>
                            {counted === undefined ? null : <span className="ml-auto tabular-nums"><span className="text-success">+{counted.added}</span> <span className="text-destructive">−{counted.removed}</span></span>}
                        </header>
                        <DiffView lines={file.lines} label={`${file.path} 의 변경`} />
                    </section>
                );
            })}
        </div>
    );
}
