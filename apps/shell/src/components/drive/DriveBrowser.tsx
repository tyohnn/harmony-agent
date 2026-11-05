"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";

import { EmptyState } from "@os-playground/blocks/empty-state";
import type { SpaceScope } from "@os-playground/agents";
import { Button } from "@os-playground/ui/components/button";
import { Plus, Upload } from "@os-playground/ui/icons";
import { cn } from "@os-playground/ui/lib/utils";

import { listSpace, uploadFile, writeFile, type DriveEntry } from "@/lib/driveApi";
import { spaceParam } from "@/lib/drive";

import { FileEditor } from "./FileEditor";
import { FileTree } from "./FileTree";
import { FileView } from "./FileView";
import { buildTree } from "./tree";

/**
 * 조직 드라이브의 공간 하나(팀 공간 · 프로젝트 공간)를 보는 칸. 왼쪽에 파일 나무, 오른쪽에 연 파일이나 새 파일 칸이 선다.
 *
 * ⚠ 창에서 쓰는 판은 창의 사람의 이름으로 쌓인다. 에이전트의 세션이 쓴 판은 그 배포의 세션으로 적힌다.
 * ⚠ 새 파일과 올린 파일은 기준 판 0 으로 쓴다. 같은 경로에 이미 파일이 있으면 창구가 충돌로 답하고, 그때는 그 파일을 연다.
 * ⚠ 올린 파일은 공간의 맨 위에 그 파일의 이름으로 선다. 그림 · PDF 같은 글이 아닌 파일도 받고, 4MB 까지다.
 * ⚠ 읽지 못하는 공간은 창구가 없는 것으로 답한다(404). 그 공간이 있는지는 알리지 않는다.
 */
type Listing = { readonly kind: "loading" } | { readonly kind: "unreadable" } | { readonly kind: "failed"; readonly error: string } | { readonly kind: "ready"; readonly entries: ReadonlyArray<DriveEntry> };

export function DriveBrowser({ space: given, openPath, className }: {
    readonly space: SpaceScope;
    /** 처음 열어 둘 파일. 채널의 파일 카드가 넘긴다 */
    readonly openPath?: string;
    readonly className?: string;
})
{
    const key = spaceParam(given);
    // ⚠ 부르는 쪽이 그릴 때마다 새 객체를 넘겨도 같은 공간이면 같은 값으로 둔다. 그러지 않으면 프로젝트 화면이 2초마다 다시 그릴 때
    //    연 파일과 고치던 글이 처음으로 돌아간다
    const space = useMemo(() => given, [key]);
    const [listing, setListing] = useState<Listing>({ kind: "loading" });
    const [open, setOpen] = useState<string | null>(openPath ?? null);
    const [creating, setCreating] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const picker = useRef<HTMLInputElement>(null);

    const reload = useCallback(async (): Promise<void> =>
    {
        const sent = await listSpace(space);

        setListing(sent.ok ? { kind: "ready", entries: sent.value } : sent.status === 404 ? { kind: "unreadable" } : { kind: "failed", error: sent.error });
    }, [space]);

    useEffect(() =>
    {
        setOpen(openPath ?? null);
        setCreating(false);
        void reload();
    }, [reload, openPath]);

    const create = async (path: string, content: string): Promise<void> =>
    {
        const saved = await writeFile(space, { path, content, baseVersion: 0 });

        if (saved.kind === "failed")
        {
            setError(saved.error);

            return;
        }

        setError(saved.kind === "conflict" ? "같은 경로에 파일이 이미 있어서 그 파일을 열었어요." : null);
        setCreating(false);
        setOpen(path);
        await reload();
    };

    const upload = async (event: ChangeEvent<HTMLInputElement>): Promise<void> =>
    {
        const file = event.target.files?.[0];

        event.target.value = "";

        if (file === undefined)
        {
            return;
        }

        const saved = await uploadFile(space, file.name, file);

        if (saved.kind === "failed")
        {
            setError(saved.error);

            return;
        }

        setError(saved.kind === "conflict" ? "같은 이름의 파일이 이미 있어서 그 파일을 열었어요." : null);
        setCreating(false);
        setOpen(file.name);
        await reload();
    };

    if (listing.kind === "unreadable")
    {
        return <EmptyState className={className} title="이 공간을 찾지 못했어요" description="팀이나 프로젝트가 지워졌거나, 볼 수 있는 공간이 아니에요." />;
    }

    const entries = listing.kind === "ready" ? listing.entries : [];
    const newFile = (
        <Button
            variant="ghost"
            size="sm"
            onClick={() =>
            {
                setError(null);
                setCreating(true);
            }}
        >
            <Plus data-icon="inline-start" aria-hidden />새 파일
        </Button>
    );

    return (
        <div data-slot="drive" className={cn("grid min-h-96 grid-cols-[minmax(12rem,16rem)_1fr] overflow-hidden rounded-lg border border-border", className)}>
            <nav aria-label="파일" className="flex min-h-0 flex-col gap-1 overflow-y-auto border-r border-border p-2 text-[length:var(--ui-text-sm)]">
                <div className="flex items-center justify-between pl-1.5">
                    <span className="font-medium text-muted-foreground">파일</span>
                    <span className="flex items-center">
                        <Button variant="ghost" size="icon-sm" aria-label="파일 올리기" title="파일 올리기" onClick={() => picker.current?.click()}><Upload aria-hidden /></Button>
                        <input ref={picker} type="file" hidden aria-label="올릴 파일" onChange={(event) => void upload(event)} />
                        {newFile}
                    </span>
                </div>
                <FileTree
                    nodes={buildTree(entries.map((entry) => entry.path))}
                    open={creating ? null : open}
                    onOpen={(path) =>
                    {
                        setError(null);
                        setCreating(false);
                        setOpen(path);
                    }}
                />
            </nav>
            <div className="flex min-h-0 min-w-0 flex-col gap-3 overflow-y-auto p-4">
                {listing.kind === "failed" ? <p role="alert" className="text-destructive">{listing.error}</p> : null}
                {error === null ? null : <p role="alert" className="text-[length:var(--ui-text-sm)] text-destructive">{error}</p>}
                {creating
                    ? <FileEditor content="" submit="파일 만들기" onSave={create} onClose={() => setCreating(false)} />
                    : open !== null
                        ? <FileView key={`${key}:${open}`} space={space} path={open} onSaved={() => void reload()} />
                        : listing.kind === "ready" && entries.length === 0
                            ? <EmptyState className="m-auto" title="아직 파일이 없어요" description="새 파일을 만들어 첫 판을 저장해 보세요." action={newFile} />
                            : listing.kind === "ready"
                                ? <p className="m-auto text-muted-foreground">왼쪽에서 파일을 골라 주세요.</p>
                                : null}
            </div>
        </div>
    );
}
