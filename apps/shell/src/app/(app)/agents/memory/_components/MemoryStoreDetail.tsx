"use client";

import { use, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";

import { MEMORY_INDEX } from "@os-playground/agents";
import { EmptyState } from "@os-playground/blocks/empty-state";
import { Button } from "@os-playground/ui/components/button";
import { BookOpen, ChevronDown, ChevronRight, File, Folder, Plus } from "@os-playground/ui/icons";

import { DetailFrame, DetailFramePending } from "@/components/config/DetailFrame";
import { folderKeys, listMemoryStores, storeId, treeOf, type MemoryStore, type TreeNode } from "@/lib/memoryStoresApi";
import { paths } from "@/lib/paths";
import { useNowOnce } from "@/lib/useNow";

import { since } from "../../_components/labels";
import { MemoryAddDialog } from "./MemoryAddDialog";
import { MemoryFilePane } from "./MemoryFilePane";

/**
 * 메모리 저장소 하나. Console 처럼 두 칸이다: 왼쪽 「내용」 나무(모두 펼치기 · 접기), 오른쪽 고른 파일(`MemoryFilePane`).
 *
 * ⚠ 저장소는 배포의 에이전트 공간 `memory/` 폴더다. 처음에는 핵심 메모리(`MEMORY.md`)가 있으면 그것을, 없으면 첫 파일을 연다.
 * ⚠ 파일을 넣거나 고치거나 지우면 목록을 다시 읽는다. 파일이 없는 저장소의 나무 자리는 「비어 있어요」다.
 */
export function MemoryStoreDetailPending()
{
    return (
        <DetailFramePending
            crumbs={[{ label: "메모리 저장소", href: paths.memoryStores() }]}
            icon={<BookOpen className="size-6 text-muted-foreground" aria-hidden />}
            actions={<Button disabled><Plus data-icon="inline-start" aria-hidden />메모리 넣기</Button>}
        >
            <div aria-busy className="py-8 text-muted-foreground">불러오는 중이에요</div>
        </DetailFramePending>
    );
}

function Nodes({ nodes, open, expanded, onToggle, onOpen, depth }: {
    readonly nodes: ReadonlyArray<TreeNode>;
    readonly open: string | undefined;
    readonly expanded: ReadonlySet<string>;
    readonly onToggle: (key: string) => void;
    readonly onOpen: (path: string) => void;
    readonly depth: number;
})
{
    return (
        <ul className="flex flex-col">
            {nodes.map((node) =>
            {
                const isFile = node.path !== undefined;
                const shown = !isFile && expanded.has(node.key);
                const Mark = isFile ? null : shown ? ChevronDown : ChevronRight;
                const Glyph = node.path === MEMORY_INDEX ? BookOpen : isFile ? File : Folder;

                return (
                    <li key={node.key}>
                        <button
                            type="button"
                            className={`flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left hover:bg-muted/60 ${open === node.path ? "bg-muted font-medium" : ""}`}
                            style={{ paddingLeft: depth * 12 + 6 }}
                            aria-expanded={isFile ? undefined : shown}
                            aria-current={open === node.path ? "true" : undefined}
                            onClick={() => (node.path === undefined ? onToggle(node.key) : onOpen(node.path))}
                        >
                            <span aria-hidden className="flex w-3 shrink-0 justify-center text-muted-foreground">{Mark === null ? null : <Mark className="size-3" />}</span>
                            <Glyph className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                            <span className="min-w-0 flex-1 truncate">{node.name}</span>
                        </button>
                        {shown ? <Nodes nodes={node.children} open={open} expanded={expanded} onToggle={onToggle} onOpen={onOpen} depth={depth + 1} /> : null}
                    </li>
                );
            })}
        </ul>
    );
}

export function MemoryStoreDetail({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = use(params);
    const [store, setStore] = useState<MemoryStore | undefined | null>(null);
    const [open, setOpen] = useState<string | undefined>(undefined);
    const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
    const [round, setRound] = useState(0);
    const now = useNowOnce();

    const reload = useCallback(() => setRound((value) => value + 1), []);

    useEffect(() =>
    {
        void listMemoryStores().then((all) => setStore(all.find((candidate) => candidate.id === id)));
    }, [id, round]);

    const tree = useMemo(() => treeOf(store?.files.map((file) => file.path) ?? []), [store]);

    if (store === null)
    {
        return <MemoryStoreDetailPending />;
    }

    if (store === undefined)
    {
        return <EmptyState className="h-full" title="메모리 저장소가 없어요" description="지워졌거나 볼 수 없는 저장소예요." action={<Button nativeButton={false} render={<Link href={paths.memoryStores()} />}>메모리 저장소 목록</Button>} />;
    }

    const paths_ = store.files.map((file) => file.path);
    const shown = open !== undefined && paths_.includes(open) ? open : paths_.includes(MEMORY_INDEX) ? MEMORY_INDEX : paths_[0];
    const toggle = (key: string): void => setExpanded((current) => (current.has(key) ? new Set([...current].filter((item) => item !== key)) : new Set([...current, key])));

    return (
        <DetailFrame
            crumbs={[{ label: "메모리 저장소", href: paths.memoryStores() }, { label: `${store.name} 메모리` }]}
            icon={<BookOpen className="size-6 text-muted-foreground" aria-hidden />}
            title={`${store.name} 메모리`}
            description={store.agentName === "" ? undefined : <>배포 <Link href={paths.deployment(store.id)} className="underline underline-offset-4">{store.name}</Link> · 에이전트 {store.agentName}</>}
            id={storeId(store.id)}
            updated={since(store.updatedAt, now)}
            actions={<MemoryAddDialog id={store.id} onAdded={(drivePath) => { setOpen(drivePath); reload(); }} />}
        >
            <div className="mt-6 grid min-h-96 grid-cols-[16rem_minmax(0,1fr)] overflow-hidden rounded-lg border border-border">
                <nav aria-label="내용" className="flex flex-col gap-2 border-r border-border p-2">
                    <div className="flex items-center gap-1 px-1.5">
                        <h2 className="mr-auto font-medium">내용</h2>
                        <Button variant="ghost" size="xs" onClick={() => setExpanded(new Set(folderKeys(tree)))}>모두 펼치기</Button>
                        <Button variant="ghost" size="xs" onClick={() => setExpanded(new Set())}>접기</Button>
                    </div>
                    {tree.length === 0
                        ? <p className="px-2 py-4 text-[length:var(--ui-text-sm)] text-muted-foreground">비어 있어요</p>
                        : <Nodes nodes={tree} open={shown} expanded={expanded} onToggle={toggle} onOpen={setOpen} depth={0} />}
                </nav>
                {shown === undefined
                    ? <EmptyState className="m-auto" title="열 메모리가 없어요" description="「메모리 넣기」로 첫 메모리를 넣어 보세요." />
                    : <MemoryFilePane key={shown} id={store.id} path={shown} canDelete={shown !== MEMORY_INDEX} onChanged={reload} />}
            </div>
        </DetailFrame>
    );
}
