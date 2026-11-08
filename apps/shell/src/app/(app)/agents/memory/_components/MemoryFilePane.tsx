"use client";

import { useCallback, useEffect, useState } from "react";

import { MEMORY_FILE_BYTES } from "@os-playground/agents";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@os-playground/ui/components/alert-dialog";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Textarea } from "@os-playground/ui/components/textarea";
import { toast } from "@os-playground/ui/components/toast";
import { MoreHorizontal, Pencil } from "@os-playground/ui/icons";

import { Markdown } from "@/components/Markdown";
import { readFile, writeFile, type DriveFile } from "@/lib/driveApi";
import { deleteMemoryFile, sizeText, storeSpace, viewPath } from "@/lib/memoryStoresApi";
import { paths } from "@/lib/paths";
import { useNowOnce } from "@/lib/useNow";

import { since } from "../../_components/labels";

/**
 * 메모리 저장소의 오른쪽 칸: 파일 하나. 「렌더링됨 | 원본」, 크기 · 업데이트 · 고친 이, 「고치기」(취소 / 저장 ⌘↵ 와 크기 세는 칸)와 `···`(내려받기 · 지우기).
 *
 * ⚠ 저장은 늘 기준 판과 함께 간다. 그사이 다른 곳에서 고쳤으면 덮지 않고 새로 읽는다. 쓰는 길은 드라이브의 파일 쓰기 그대로다.
 * ⚠ 핵심 메모리(`MEMORY.md`)는 지울 수 없다. 고치는 단추는 쓸 수 있는 사람(`writable`)에게만 선다.
 * ⚠ 글이 아닌 파일은 내용을 읽지 못해 「받기」만 둔다.
 */
type View = "rendered" | "raw";

const bytesOf = (text: string): number => new TextEncoder().encode(text).length;

export function MemoryFilePane({ id, path, canDelete, onChanged }: { readonly id: string; readonly path: string; readonly canDelete: boolean; readonly onChanged: () => void })
{
    const space = storeSpace(id);
    const [file, setFile] = useState<DriveFile | undefined | null>(null);
    const [view, setView] = useState<View>("rendered");
    const [draft, setDraft] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const now = useNowOnce();

    const load = useCallback(() => void readFile(storeSpace(id), path).then(setFile), [id, path]);

    useEffect(() =>
    {
        setFile(null);
        setDraft(null);
        load();
    }, [load]);

    const save = async (): Promise<void> =>
    {
        if (file === null || file === undefined || draft === null || saving || bytesOf(draft) > MEMORY_FILE_BYTES)
        {
            return;
        }

        setSaving(true);

        const saved = await writeFile(space, { path, content: draft, baseVersion: file.version });

        setSaving(false);

        switch (saved.kind)
        {
            case "written":
                toast.add({ title: "저장했어요", type: "success" });
                setDraft(null);
                onChanged();
                break;
            case "unchanged":
                toast.add({ title: "바뀐 것이 없어 그대로 뒀어요", type: "info" });
                setDraft(null);
                break;
            case "conflict":
                toast.add({ title: "그사이 다른 곳에서 고쳤어요", description: "새로 읽었으니 다시 고쳐 주세요.", type: "error" });
                setDraft(null);
                break;
            case "failed":
                toast.add({ title: saved.error, type: "error" });
                break;
        }

        load();
    };

    const remove = async (): Promise<void> =>
    {
        const sent = await deleteMemoryFile(id, path);

        toast.add(sent.ok ? { title: "지웠어요", type: "success" } : { title: sent.error, type: "error" });

        if (sent.ok)
        {
            onChanged();
        }
    };

    if (file === null)
    {
        return <div aria-busy className="p-6 text-muted-foreground">불러오는 중이에요</div>;
    }

    if (file === undefined)
    {
        return <p className="p-6 text-muted-foreground">파일을 찾지 못했어요. 목록에서 다시 골라 주세요.</p>;
    }

    const used = draft === null ? 0 : bytesOf(draft);
    const over = used > MEMORY_FILE_BYTES;

    return (
        <section aria-label={viewPath(path)} className="flex min-w-0 flex-1 flex-col">
            <header className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
                <h3 className="min-w-0 truncate font-mono font-medium">{viewPath(path)}</h3>
                <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">{sizeText(file.size)} · {since(file.updatedAt, now)} · {file.by}</span>
                <div className="ml-auto flex items-center gap-2">
                    {draft === null && file.content !== null
                        ? (
                            <div role="group" aria-label="보기" className="flex rounded-md bg-muted p-0.5">
                                <Button type="button" size="sm" variant={view === "rendered" ? "secondary" : "ghost"} aria-pressed={view === "rendered"} onClick={() => setView("rendered")}>렌더링됨</Button>
                                <Button type="button" size="sm" variant={view === "raw" ? "secondary" : "ghost"} aria-pressed={view === "raw"} onClick={() => setView("raw")}>원본</Button>
                            </div>
                        )
                        : null}
                    {draft === null && file.content !== null && file.writable
                        ? <Button variant="outline" size="sm" onClick={() => setDraft(file.content ?? "")}><Pencil data-icon="inline-start" aria-hidden />고치기</Button>
                        : null}
                    <DropdownMenu>
                        <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="더 보기" />}><MoreHorizontal aria-hidden /></DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            <DropdownMenuItem render={<a href={paths.driveRawApi(space, path)} download />}>내려받기</DropdownMenuItem>
                            {canDelete ? <DropdownMenuItem variant="destructive" onClick={() => setConfirmDelete(true)}>지우기</DropdownMenuItem> : null}
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto p-4">
                {draft !== null
                    ? (
                        <form
                            aria-label={`${viewPath(path)} 고치기`}
                            className="flex h-full flex-col gap-3"
                            onSubmit={(event) =>
                            {
                                event.preventDefault();
                                void save();
                            }}
                        >
                            <Textarea
                                aria-label="내용"
                                autoFocus
                                className="min-h-64 flex-1 font-mono text-[length:var(--ui-text-sm)]"
                                value={draft}
                                onChange={(event) => setDraft(event.target.value)}
                                onKeyDown={(event) =>
                                {
                                    if (event.key === "Enter" && (event.metaKey || event.ctrlKey))
                                    {
                                        event.preventDefault();
                                        void save();
                                    }
                                }}
                            />
                            <div className="flex items-center gap-3">
                                <span className={`text-[length:var(--ui-text-sm)] ${over ? "text-destructive" : "text-muted-foreground"}`}>{sizeText(used)} / {sizeText(MEMORY_FILE_BYTES)}</span>
                                <div className="ml-auto flex gap-2">
                                    <Button type="button" variant="ghost" onClick={() => setDraft(null)}>취소</Button>
                                    <Button type="submit" disabled={saving || over}>저장 <kbd className="font-sans text-[length:var(--ui-text-xs)] opacity-70">⌘↵</kbd></Button>
                                </div>
                            </div>
                        </form>
                    )
                    : file.content === null
                    ? <p className="text-muted-foreground">글로 볼 수 없는 파일이에요. 내려받아 열어 주세요.</p>
                    : view === "rendered"
                    ? <Markdown text={file.content} />
                    : <pre className="whitespace-pre-wrap break-words font-mono text-[length:var(--ui-text-sm)]">{file.content}</pre>}
            </div>

            <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>이 메모리를 지울까요?</AlertDialogTitle>
                        <AlertDialogDescription>{viewPath(path)}의 내용이 사라져요. 지난 버전은 드라이브의 버전 기록에 남아요.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>닫기</AlertDialogCancel>
                        <AlertDialogAction variant="destructive" onClick={() => { setConfirmDelete(false); void remove(); }}>지우기</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </section>
    );
}
