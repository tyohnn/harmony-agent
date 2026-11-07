"use client";

import { useRef, useState } from "react";

import { Button } from "@os-playground/ui/components/button";
import { Folder, X } from "@os-playground/ui/icons";

import type { SkillSource } from "@/lib/attachApi";
import { pickFolder, sizeLabel } from "@/lib/skillFolder";

/**
 * 스킬 폴더 고르기(2026-11-07). 고르면 `SKILL.md` 글 대신 폴더가 판이 된다.
 *
 * ⚠ 폴더를 고르는 입력은 `webkitdirectory` 다. 표준 속성이 아니라 React 가 타입을 모르므로 ref 로 단다.
 */
export function SkillFolderPicker({ label, folder, onFolder, disabled }: {
    readonly label: string;
    readonly folder: Extract<SkillSource, { kind: "folder" }> | null;
    readonly onFolder: (folder: Extract<SkillSource, { kind: "folder" }> | null) => void;
    readonly disabled?: boolean;
})
{
    const input = useRef<HTMLInputElement | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [skipped, setSkipped] = useState(0);
    const size = folder?.files.reduce((sum, each) => sum + each.file.size, 0) ?? 0;

    const take = (list: FileList | null): void =>
    {
        if (list === null || list.length === 0)
        {
            return;
        }

        const picked = pickFolder([...list]);

        if (!picked.ok)
        {
            setError(picked.reason);
            onFolder(null);

            return;
        }

        setError(null);
        setSkipped(picked.skipped);
        onFolder({ kind: "folder", files: picked.files });
    };

    return (
        <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => input.current?.click()}>
                    <Folder data-icon="inline-start" aria-hidden />폴더 고르기
                </Button>
                <input
                    ref={(node) =>
                    {
                        input.current = node;
                        node?.setAttribute("webkitdirectory", "");
                    }}
                    type="file"
                    multiple
                    hidden
                    aria-label={label}
                    onChange={(event) =>
                    {
                        take(event.target.files);
                        event.target.value = "";
                    }}
                />
                {folder === null
                    ? null
                    : (
                        <>
                            <span className="text-[length:var(--ui-text-sm)]">{`파일 ${folder.files.length}개 · ${sizeLabel(size)}`}</span>
                            <Button type="button" variant="ghost" size="icon-sm" aria-label="고른 폴더 빼기" onClick={() => onFolder(null)}><X aria-hidden /></Button>
                        </>
                    )}
            </div>
            {error === null ? null : <p role="alert" className="text-[length:var(--ui-text-sm)] text-destructive">{error}</p>}
            {folder === null || skipped === 0 ? null : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{`숨김 파일 ${skipped}개는 빼고 올려요.`}</p>}
        </div>
    );
}
