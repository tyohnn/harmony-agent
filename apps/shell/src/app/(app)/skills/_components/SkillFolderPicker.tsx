"use client";

import { useRef, useState, type DragEvent } from "react";

import { Button } from "@os-playground/ui/components/button";
import { Folder, X } from "@os-playground/ui/icons";

import type { SkillSource } from "@/lib/skillsApi";
import { pickFolder, sizeLabel, type PickedFile } from "@/lib/skillFolder";

/**
 * 스킬 폴더 선택(2026-11-07). 선택하면 `SKILL.md` 텍스트 대신 폴더가 버전이 된다.
 *
 * ⚠ 폴더를 선택하는 입력은 `webkitdirectory` 다. 표준 속성이 아니라 React 가 타입을 모르므로 ref 로 단다.
 * ⚠ `zone` 이면 끌어 놓는 버전이 선다(2026-11-08). 끌어 놓은 폴더는 `webkitGetAsEntry` 로 내려가며 읽고, 선택한 폴더와 같은 모양(`webkitRelativePath`)으로 맞춰 같은 검사를 지난다.
 */
type FolderSource = Extract<SkillSource, { kind: "folder" }>;

interface EntryLike
{
    readonly isFile: boolean;
    readonly isDirectory: boolean;
    readonly fullPath: string;
    file?: (done: (file: File) => void, fail: () => void) => void;
    createReader?: () => { readEntries: (done: (entries: ReadonlyArray<EntryLike>) => void, fail: () => void) => void };
}

const readAll = (entry: EntryLike): Promise<ReadonlyArray<File>> =>
{
    if (entry.isFile && entry.file !== undefined)
    {
        const read = entry.file;

        return new Promise((resolve) => read.call(entry, (file) =>
        {
            Object.defineProperty(file, "webkitRelativePath", { value: entry.fullPath.replace(/^\//, "") });
            resolve([file]);
        }, () => resolve([])));
    }

    if (!entry.isDirectory || entry.createReader === undefined)
    {
        return Promise.resolve([]);
    }

    const reader = entry.createReader();
    const all: EntryLike[] = [];
    // readEntries 는 한 번에 일부만 준다. 빈 답이 올 때까지 거듭 읽는다
    const more = (): Promise<void> => new Promise((resolve) => reader.readEntries((entries) =>
    {
        if (entries.length === 0)
        {
            resolve();

            return;
        }

        all.push(...entries);
        void more().then(resolve);
    }, () => resolve()));

    return more().then(() => Promise.all(all.map(readAll))).then((lists) => lists.flat());
};

export function SkillFolderPicker({ label, folder, onFolder, disabled, zone = false }: {
    readonly label: string;
    readonly folder: FolderSource | null;
    readonly onFolder: (folder: FolderSource | null) => void;
    readonly disabled?: boolean;
    readonly zone?: boolean;
})
{
    const input = useRef<HTMLInputElement | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [skipped, setSkipped] = useState(0);
    const [over, setOver] = useState(false);
    const size = folder?.files.reduce((sum, each) => sum + each.file.size, 0) ?? 0;

    const take = (list: ReadonlyArray<File>): void =>
    {
        if (list.length === 0)
        {
            return;
        }

        const picked = pickFolder<PickedFile & File>(list);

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

    const drop = (event: DragEvent<HTMLDivElement>): void =>
    {
        event.preventDefault();
        setOver(false);

        if (disabled === true)
        {
            return;
        }

        const entries = [...event.dataTransfer.items].flatMap((item) =>
        {
            const entry = (item as DataTransferItem & { webkitGetAsEntry?: () => EntryLike | null }).webkitGetAsEntry?.();

            return entry === null || entry === undefined ? [] : [entry];
        });

        void Promise.all(entries.map(readAll)).then((lists) => take(lists.flat()));
    };

    const controls = (
        <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => input.current?.click()}>
                <Folder data-icon="inline-start" aria-hidden />폴더 선택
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
                    take([...(event.target.files ?? [])]);
                    event.target.value = "";
                }}
            />
            {folder === null
                ? null
                : (
                    <>
                        <span className="text-[length:var(--ui-text-sm)]">{`파일 ${folder.files.length}개 · ${sizeLabel(size)}`}</span>
                        <Button type="button" variant="ghost" size="icon-sm" aria-label="선택한 폴더 제거" onClick={() => onFolder(null)}><X aria-hidden /></Button>
                    </>
                )}
        </div>
    );

    return (
        <div className="flex flex-col gap-1">
            {zone
                ? (
                    <div
                        data-slot="skill-drop"
                        data-over={over || undefined}
                        className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border px-4 py-5 text-center data-over:border-ring data-over:bg-muted/40"
                        onDragOver={(event) =>
                        {
                            event.preventDefault();
                            setOver(true);
                        }}
                        onDragLeave={() => setOver(false)}
                        onDrop={drop}
                    >
                        <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">여기에 스킬 폴더를 끌어 놓거나 선택해 주세요</span>
                        {controls}
                    </div>
                )
                : controls}
            {error === null ? null : <p role="alert" className="text-[length:var(--ui-text-sm)] text-destructive">{error}</p>}
            {folder === null || skipped === 0 ? null : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{`숨김 파일 ${skipped}개는 제외하고 업로드해요.`}</p>}
        </div>
    );
}
