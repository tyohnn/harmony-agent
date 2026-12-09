"use client";

import { useEffect, useState, type ReactNode } from "react";

import { BookOpen, ChevronDown, ChevronRight, File, Folder } from "@os-playground/ui/icons";

import { ancestors, isMemoryFolder, nodeKey, nodeLabel, type DriveNode } from "./tree";

/**
 * 공간의 파일 나무. 폴더를 누르면 펴고 접고, 파일을 누르면 연다.
 *
 * ⚠ 공간 맨 위의 `memory/` 는 「메모리」로 책 아이콘과 함께 선다(`nodeLabel`).
 * ⚠ 파일을 열면 그 파일을 담은 폴더를 편다. 새 파일을 깊은 경로에 만들어도 그 파일이 바로 보여야 한다. 편 뒤에는 사람이 다시 접을 수 있다.
 * ⚠ 공간이 아닌 폴더(스킬의 버전)는 `memory={false}` 로 `memory/` 를 여느 폴더로 그리고, `trailing` 으로 줄 끝에 크기 · 바뀜 표시를 단다.
 */
interface TreeOptions
{
    readonly memory: boolean;
    readonly trailing?: (node: DriveNode) => ReactNode;
}

function Nodes({ nodes, open, expanded, onToggle, onOpen, depth, options }: {
    readonly nodes: ReadonlyArray<DriveNode>;
    readonly open: string | null;
    readonly expanded: ReadonlySet<string>;
    readonly onToggle: (path: string) => void;
    readonly onOpen: (path: string) => void;
    readonly depth: number;
    readonly options: TreeOptions;
})
{
    return (
        <ul className="flex flex-col">
            {nodes.map((node) =>
            {
                const shown = node.kind === "dir" && expanded.has(node.path);
                const Mark = node.kind === "dir" ? (shown ? ChevronDown : ChevronRight) : null;
                const Glyph = options.memory && isMemoryFolder(node) ? BookOpen : node.kind === "dir" ? Folder : File;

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
                            <span className="truncate">{options.memory ? nodeLabel(node) : node.name}</span>
                            {options.trailing === undefined ? null : <span className="ml-auto flex shrink-0 items-center gap-1">{options.trailing(node)}</span>}
                        </button>
                        {shown ? <Nodes nodes={node.children} open={open} expanded={expanded} onToggle={onToggle} onOpen={onOpen} depth={depth + 1} options={options} /> : null}
                    </li>
                );
            })}
        </ul>
    );
}

export function FileTree({ nodes, open, onOpen, memory = true, trailing, expandedAtFirst = [] }: {
    readonly nodes: ReadonlyArray<DriveNode>;
    readonly open: string | null;
    readonly onOpen: (path: string) => void;
    readonly memory?: boolean;
    readonly trailing?: (node: DriveNode) => ReactNode;
    readonly expandedAtFirst?: ReadonlyArray<string>;
})
{
    const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set(expandedAtFirst));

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
            options={trailing === undefined ? { memory } : { memory, trailing }}
        />
    );
}
