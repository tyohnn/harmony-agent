"use client";

import { useEffect, useState } from "react";

import { BookOpen, ChevronDown, ChevronRight, File, Folder } from "@os-playground/ui/icons";

import { ancestors, isMemoryFolder, nodeKey, nodeLabel, type DriveNode } from "./tree";

/**
 * 공간의 파일 나무. 폴더를 누르면 펴고 접고, 파일을 누르면 연다.
 *
 * ⚠ 공간 맨 위의 `memory/` 는 「메모리」로 책 아이콘과 함께 선다(`nodeLabel`).
 * ⚠ 파일을 열면 그 파일을 담은 폴더를 편다. 새 파일을 깊은 경로에 만들어도 그 파일이 바로 보여야 한다. 편 뒤에는 사람이 다시 접을 수 있다.
 */
function Nodes({ nodes, open, expanded, onToggle, onOpen, depth }: {
    readonly nodes: ReadonlyArray<DriveNode>;
    readonly open: string | null;
    readonly expanded: ReadonlySet<string>;
    readonly onToggle: (path: string) => void;
    readonly onOpen: (path: string) => void;
    readonly depth: number;
})
{
    return (
        <ul className="flex flex-col">
            {nodes.map((node) =>
            {
                const shown = node.kind === "dir" && expanded.has(node.path);
                const Mark = node.kind === "dir" ? (shown ? ChevronDown : ChevronRight) : null;
                const Glyph = isMemoryFolder(node) ? BookOpen : node.kind === "dir" ? Folder : File;

                return (
                    <li key={nodeKey(node)}>
                        <button
                            type="button"
                            className={`flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left hover:bg-muted/60 ${open === node.path && node.kind === "file" ? "bg-muted font-medium" : ""}`}
                            style={{ paddingLeft: depth * 12 + 6 }}
                            aria-expanded={node.kind === "dir" ? shown : undefined}
                            aria-current={node.kind === "file" && open === node.path ? "true" : undefined}
                            onClick={() => (node.kind === "dir" ? onToggle(node.path) : onOpen(node.path))}
                        >
                            <span aria-hidden className="flex w-3 shrink-0 justify-center text-muted-foreground">{Mark === null ? null : <Mark className="size-3" />}</span>
                            <Glyph className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                            <span className="truncate">{nodeLabel(node)}</span>
                        </button>
                        {shown ? <Nodes nodes={node.children} open={open} expanded={expanded} onToggle={onToggle} onOpen={onOpen} depth={depth + 1} /> : null}
                    </li>
                );
            })}
        </ul>
    );
}

export function FileTree({ nodes, open, onOpen }: { readonly nodes: ReadonlyArray<DriveNode>; readonly open: string | null; readonly onOpen: (path: string) => void })
{
    const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());

    useEffect(() =>
    {
        if (open !== null)
        {
            setExpanded((current) => new Set([...current, ...ancestors(open)]));
        }
    }, [open]);

    return (
        <Nodes
            nodes={nodes}
            open={open}
            expanded={expanded}
            onToggle={(path) => setExpanded((current) => (current.has(path) ? new Set([...current].filter((item) => item !== path)) : new Set([...current, path])))}
            onOpen={onOpen}
            depth={0}
        />
    );
}
