"use client";

import { useEffect, useState } from "react";

import { CodeBlock } from "@os-playground/ui/blocks/code-block";
import { Input } from "@os-playground/ui/components/input";
import { Folder, Search } from "@os-playground/ui/icons";

import { paths } from "@/lib/paths";

/**
 * 파일. 실물 앱처럼 왼쪽에 연 파일, 오른쪽에 「파일 필터링…」 칸과 나무가 선다(화면 사진).
 *
 * ⚠ 열린 파일이 없으면 「열린 파일이 여기에 표시됩니다」와 다음 걸음을 적는다.
 * ⚠ 나무와 내용은 작업 폴더에서 읽는다(`/api/sessions/[id]/files`). 대화가 바꾼 파일을 바로 볼 수 있다.
 */
interface FileNode
{
    readonly path: string;
    readonly name: string;
    readonly kind: "file" | "dir";
    readonly children?: ReadonlyArray<FileNode>;
}

const isNode = (value: unknown): value is FileNode =>
    typeof value === "object" && value !== null && "path" in value && "name" in value && "kind" in value
    && typeof value.path === "string" && typeof value.name === "string" && (value.kind === "file" || value.kind === "dir");

const matches = (node: FileNode, filter: string): boolean =>
    filter === "" || node.path.toLowerCase().includes(filter.toLowerCase()) || (node.children ?? []).some((child) => matches(child, filter));

function Tree({ nodes, filter, open, onOpen, depth }: {
    readonly nodes: ReadonlyArray<FileNode>;
    readonly filter: string;
    readonly open: string | null;
    readonly onOpen: (path: string) => void;
    readonly depth: number;
})
{
    const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());

    return (
        <ul className="flex flex-col">
            {nodes.filter((node) => matches(node, filter)).map((node) => (
                <li key={node.path}>
                    <button
                        type="button"
                        className={`flex w-full items-center gap-1 rounded py-1 text-left hover:bg-muted/60 ${open === node.path ? "bg-muted" : ""}`}
                        style={{ paddingLeft: depth * 12 + 4 }}
                        aria-expanded={node.kind === "dir" ? expanded.has(node.path) || filter !== "" : undefined}
                        onClick={() => (node.kind === "dir"
                            ? setExpanded((current) => (current.has(node.path) ? new Set([...current].filter((path) => path !== node.path)) : new Set([...current, node.path])))
                            : onOpen(node.path))}
                    >
                        <span aria-hidden className="w-3 text-muted-foreground">{node.kind === "dir" ? (expanded.has(node.path) || filter !== "" ? "▾" : "▸") : ""}</span>
                        <span className="truncate">{node.name}</span>
                    </button>
                    {node.kind === "dir" && (expanded.has(node.path) || filter !== "")
                        ? <Tree nodes={node.children ?? []} filter={filter} open={open} onOpen={onOpen} depth={depth + 1} />
                        : null}
                </li>
            ))}
        </ul>
    );
}

export function FilesPanel({ sessionId, openPath, onOpen }: { readonly sessionId: string; readonly openPath: string | null; readonly onOpen: (path: string | null) => void })
{
    const [nodes, setNodes] = useState<ReadonlyArray<FileNode>>([]);
    const [filter, setFilter] = useState("");
    const [content, setContent] = useState<{ path: string; text: string } | { path: string; error: string } | null>(null);

    useEffect(() =>
    {
        void fetch(paths.filesApi(sessionId))
            .then(async (response) => (await response.json()) as unknown)
            .then((body) => setNodes(Array.isArray(body) ? body.filter(isNode) : []))
            .catch(() => setNodes([]));
    }, [sessionId, openPath]);

    useEffect(() =>
    {
        if (openPath === null)
        {
            setContent(null);

            return;
        }

        void fetch(paths.fileContentApi(sessionId, openPath))
            .then(async (response) =>
            {
                const body: unknown = await response.json();

                setContent(response.ok && typeof body === "object" && body !== null && "text" in body && typeof body.text === "string"
                    ? { path: openPath, text: body.text }
                    : { path: openPath, error: response.status === 415 ? "글로 읽을 수 없는 파일이에요." : "파일을 읽지 못했어요." });
            })
            .catch(() => setContent({ path: openPath, error: "파일을 읽지 못했어요." }));
    }, [sessionId, openPath]);

    return (
        <div className="flex h-full min-h-0">
            <div className="flex min-w-0 flex-1 flex-col overflow-auto p-3">
                {content === null
                    ? (
                        <div className="m-auto flex max-w-xs flex-col items-center gap-2 text-center">
                            <Folder className="size-6 text-muted-foreground" aria-hidden />
                            <p className="font-medium">열린 파일이 여기에 표시됩니다</p>
                            <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">트리에서 파일을 선택하거나, 대화 내의 파일 경로를 클릭하세요.</p>
                        </div>
                    )
                    : "text" in content
                        ? <CodeBlock size="sm" title={content.path} code={content.text} />
                        : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{content.error}</p>}
            </div>
            <div className="flex w-56 shrink-0 flex-col gap-2 overflow-auto border-l border-border p-2 text-[length:var(--ui-text-sm)]">
                <div className="relative">
                    <Search className="absolute top-1/2 left-2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                    <Input aria-label="파일 필터링" placeholder="파일 필터링..." className="pl-8" value={filter} onChange={(event) => setFilter(event.target.value)} />
                </div>
                <Tree nodes={nodes} filter={filter} open={openPath} onOpen={onOpen} depth={0} />
            </div>
        </div>
    );
}
