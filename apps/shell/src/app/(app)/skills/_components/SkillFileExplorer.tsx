"use client";

import { useState } from "react";

import { Button } from "@os-playground/ui/components/button";
import { ChevronDown, File, Folder, Plus, Trash } from "@os-playground/ui/icons";

import { SKILL_ENTRY_PATH, cleanPath } from "./skillText";
import { creationProblem, filesUnder, joinPath, treeRows } from "./skillTree";

/**
 * 스킬 만들기 창의 파일 나무(2026-11-10, VS Code 의 탐색기처럼). 왼쪽 위의 「탐색기」 글 맞은편 오른쪽 끝에 아이콘 단추(새 파일 · 새 폴더 · 삭제, 이름은 `aria-label` 과 `title`)가 선다. 「새 파일」 · 「새 폴더」는 고른 폴더(파일을 골랐으면 그 파일이 든 폴더, 아무것도 없으면 맨 위) 안에
 * 이름을 적는 칸을 열고, 엔터로 만들고 Esc 로 거둔다. 고른 것을 「삭제」하면 폴더는 그 아래 파일째 빠진다.
 *
 * ⚠ 만들 때 이름의 문제(같은 이름 · 숨김 · 상위 폴더)는 칸 아래에 알리고 만들지 않는다. `SKILL.md` 는 늘 첫 줄이고 지우지 못한다.
 * ⚠ 폴더 안에 파일이 하나도 없으면 올릴 때 빠진다. 장부의 판이 경로의 목록이라 빈 폴더를 적을 자리가 없다.
 */
/** 아이콘 모서리에 작은 「+」를 붙인 새로 만들기 아이콘 */
function Added({ icon }: { readonly icon: React.ReactNode })
{
    return <span aria-hidden className="relative inline-flex">{icon}<Plus className="absolute -right-1.5 -top-1.5 size-2.5 rounded-full bg-background" /></span>;
}

const INDENT = ["pl-2", "pl-5", "pl-8", "pl-11", "pl-14", "pl-16"] as const;

interface Item
{
    readonly key: number;
    readonly path: string;
}

type Selected = { readonly kind: "file" | "folder"; readonly path: string } | null;

const parentOf = (path: string): string => path.split("/").slice(0, -1).join("/");

export function SkillFileExplorer({ files, folders, active, disabled = false, onActive, onAddFile, onAddFolder, onRemoveFile, onRemoveFolder }: {
    readonly files: ReadonlyArray<Item>;
    readonly folders: ReadonlyArray<string>;
    readonly active: number | "entry";
    readonly disabled?: boolean;
    readonly onActive: (active: number | "entry") => void;
    readonly onAddFile: (path: string) => void;
    readonly onAddFolder: (path: string) => void;
    readonly onRemoveFile: (key: number) => void;
    readonly onRemoveFolder: (path: string) => void;
})
{
    const [selected, setSelected] = useState<Selected>(null);
    const [creating, setCreating] = useState<{ readonly kind: "file" | "folder"; readonly parent: string } | null>(null);
    const [draft, setDraft] = useState("");
    const [problem, setProblem] = useState<string | undefined>(undefined);
    const paths = files.map((file) => file.path);
    const rows = treeRows(paths, folders);
    const target = selected === null ? "" : selected.kind === "folder" ? selected.path : parentOf(selected.path);

    const begin = (kind: "file" | "folder"): void =>
    {
        setCreating({ kind, parent: target });
        setDraft("");
        setProblem(undefined);
    };

    const cancel = (): void =>
    {
        setCreating(null);
        setDraft("");
        setProblem(undefined);
    };

    const confirm = (): void =>
    {
        if (creating === null)
        {
            return;
        }

        const found = creationProblem(creating.kind, creating.parent, draft, paths, folders);

        if (found !== undefined)
        {
            setProblem(found);

            return;
        }

        const path = cleanPath(joinPath(creating.parent, draft));

        if (creating.kind === "file")
        {
            onAddFile(path);
            setSelected({ kind: "file", path });
        }
        else
        {
            onAddFolder(path);
            setSelected({ kind: "folder", path });
        }

        cancel();
    };

    const remove = (): void =>
    {
        if (selected === null || selected.path === SKILL_ENTRY_PATH)
        {
            return;
        }

        if (selected.kind === "folder")
        {
            for (const gone of filesUnder(selected.path, paths))
            {
                const item = files.find((file) => file.path === gone);

                if (item !== undefined)
                {
                    onRemoveFile(item.key);
                }
            }

            onRemoveFolder(selected.path);
        }
        else
        {
            const item = files.find((file) => file.path === selected.path);

            if (item !== undefined)
            {
                onRemoveFile(item.key);
            }
        }

        setSelected(null);
    };

    const input = (depth: number): React.ReactNode => creating === null
        ? null
        : (
            <div className={`flex flex-col gap-1 pr-2 ${INDENT[Math.min(depth, INDENT.length - 1)] ?? "pl-2"}`}>
                <div className="flex items-center gap-1.5">
                    {creating.kind === "folder" ? <Folder className="size-3.5 shrink-0" aria-hidden /> : <File className="size-3.5 shrink-0" aria-hidden />}
                    <input
                        autoFocus
                        aria-label={creating.kind === "file" ? "새 파일 이름" : "새 폴더 이름"}
                        value={draft}
                        placeholder={creating.kind === "file" ? "notes.md" : "scripts"}
                        className="min-w-0 flex-1 rounded border border-ring bg-background px-1.5 py-0.5 text-[length:var(--ui-text-sm)] outline-none"
                        onChange={(event) =>
                        {
                            setDraft(event.target.value);
                            setProblem(undefined);
                        }}
                        onKeyDown={(event) =>
                        {
                            if (event.key === "Enter")
                            {
                                event.preventDefault();
                                confirm();
                            }
                            else if (event.key === "Escape")
                            {
                                event.preventDefault();
                                cancel();
                            }
                        }}
                    />
                </div>
                {problem === undefined ? null : <span role="alert" className="pl-5 text-[length:var(--ui-text-xs)] text-destructive">{problem}</span>}
            </div>
        );

    return (
        <div data-slot="skill-explorer" className="flex flex-col gap-1 rounded-xl border border-border bg-muted/30 p-1.5">
            <div className="flex items-center gap-1">
                <span className="pl-2 text-[length:var(--ui-text-xs)] font-medium text-muted-foreground">탐색기</span>
                <div className="ml-auto flex items-center gap-0.5">
                    <Button type="button" variant="ghost" size="icon-sm" aria-label="새 파일" title="새 파일" disabled={disabled} onClick={() => begin("file")}><Added icon={<File aria-hidden />} /></Button>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label="새 폴더" title="새 폴더" disabled={disabled} onClick={() => begin("folder")}><Added icon={<Folder aria-hidden />} /></Button>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label="삭제" title="삭제" disabled={disabled || selected === null || selected.path === SKILL_ENTRY_PATH} onClick={remove}><Trash aria-hidden /></Button>
                </div>
            </div>
            <nav aria-label="만들 파일" className="flex flex-col text-[length:var(--ui-text-sm)]">
                {rows.map((row) =>
                {
                    const item = row.kind === "file" ? files.find((file) => file.path === row.path) : undefined;
                    const isEntry = row.path === SKILL_ENTRY_PATH && row.kind === "file";
                    const current = isEntry ? active === "entry" : item !== undefined && active === item.key;
                    const picked = selected !== null && selected.kind === row.kind && selected.path === row.path;

                    return (
                        <div key={`${row.kind}:${row.path}`}>
                            <button
                                type="button"
                                aria-current={current ? "true" : undefined}
                                data-selected={picked || undefined}
                                className={`flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left hover:bg-muted/60 data-selected:bg-muted ${INDENT[Math.min(row.depth, INDENT.length - 1)] ?? "pl-2"} ${current ? "font-medium" : ""}`}
                                onClick={() =>
                                {
                                    setSelected({ kind: row.kind, path: row.path });

                                    if (row.kind === "file")
                                    {
                                        onActive(isEntry ? "entry" : item?.key ?? "entry");
                                    }
                                }}
                            >
                                {row.kind === "folder" ? <ChevronDown className="size-3.5 shrink-0" aria-hidden /> : null}
                                {row.kind === "folder" ? <Folder className="size-3.5 shrink-0" aria-hidden /> : <File className="size-3.5 shrink-0" aria-hidden />}
                                <span className="truncate">{row.name}</span>
                            </button>
                            {creating !== null && ((row.kind === "folder" && creating.parent === row.path) || (isEntry && creating.parent === "")) ? input(row.kind === "folder" ? row.depth + 1 : 0) : null}
                        </div>
                    );
                })}
            </nav>
        </div>
    );
}
