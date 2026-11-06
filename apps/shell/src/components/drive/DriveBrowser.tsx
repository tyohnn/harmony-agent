"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";

import { EmptyState } from "@os-playground/blocks/empty-state";
import type { SpaceScope } from "@os-playground/agents";
import { Button } from "@os-playground/ui/components/button";
import { Link, Plus, Share, Upload } from "@os-playground/ui/icons";
import { cn } from "@os-playground/ui/lib/utils";

import { listSpace, uploadFile, writeFile, type DriveEntry, type SharedMark } from "@/lib/driveApi";
import { parseSpace, spaceParam } from "@/lib/drive";
import { saveLink } from "@/lib/linkApi";

import { FileEditor } from "./FileEditor";
import { FileTree } from "./FileTree";
import { FileView } from "./FileView";
import { LinkPaste } from "./LinkPaste";
import { MemoryApproval } from "./MemoryApproval";
import { buildTree } from "./tree";

/**
 * 조직 드라이브의 공간 하나(팀 공간 · 프로젝트 공간)를 보는 칸. 왼쪽에 파일 나무, 오른쪽에 연 파일이나 새 파일 칸이 선다.
 *
 * ⚠ 창에서 쓰는 판은 창의 사람의 이름으로 쌓인다. 에이전트의 세션이 쓴 판은 그 배포의 세션으로 적힌다.
 * ⚠ 새 파일과 올린 파일은 기준 판 0 으로 쓴다. 같은 경로에 이미 파일이 있으면 창구가 충돌로 답하고, 그때는 그 파일을 연다.
 * ⚠ 올린 파일은 공간의 맨 위에 그 파일의 이름으로 선다. 그림 · PDF 같은 글이 아닌 파일도 받고, 4MB 까지다.
 * ⚠ 읽지 못하는 공간은 창구가 없는 것으로 답한다(404). 그 공간이 있는지는 알리지 않는다.
 * ⚠ 칸은 테두리 · 둥근 모서리 없이 놓인 자리(드라이브 화면의 본문 · 채널의 「파일 및 링크」 탭)를 그대로 채운다. 위쪽 경계는 놓는 쪽이 정한다.
 * ⚠ 이 공간이 공유받은 파일은 파일 나무 밑의 「공유받은 파일」에 어느 공간에서 왔는지와 함께 따로 선다. 경로가 이 공간의 파일과 겹쳐도 두 줄이 따로 서고,
 *    공유받은 파일은 주인 공간의 주소로 연다. 그래서 연 파일은 경로만이 아니라 공간과 경로로 기억한다.
 * ⚠ 쓰지 못하는 공간(`readOnly`, 소유자가 아닌 사람의 에이전트 공간)은 만들기 단추 없이 읽기만 한다. 창구도 같은 판정으로 거절한다.
 * ⚠ 에이전트 공간의 정리 제안(`memory/.proposed/…`)을 열면 파일 위에 「받아들이기」 · 「거절하기」가 선다(`MemoryApproval`). 소유자가 아니면 글만 선다.
 * ⚠ 「링크 붙여 넣기」는 주소를 링크 파일(`.link`)로 공간의 맨 위에 둔다(2026-11-06). 같은 이름의 링크가 있으면 그 파일을 연다.
 */
type Listing = { readonly kind: "loading" } | { readonly kind: "unreadable" } | { readonly kind: "failed"; readonly error: string } | { readonly kind: "ready"; readonly entries: ReadonlyArray<DriveEntry> };

/** 연 파일. 공유받은 파일이면 어느 공간에서 왔는지를 함께 든다 */
interface Opened
{
    readonly path: string;
    readonly shared?: SharedMark;
}

export function DriveBrowser({ space: given, openPath, readOnly, className }: {
    readonly space: SpaceScope;
    /** 처음 열어 둘 파일. 채널의 파일 카드가 넘긴다 */
    readonly openPath?: string;
    /** 이 공간에 쓰지 못하는 까닭. 주면 만들기 · 올리기 · 링크 단추를 걷고 그 글을 파일 나무 위에 적는다 */
    readonly readOnly?: string;
    readonly className?: string;
})
{
    const key = spaceParam(given);
    // ⚠ 부르는 쪽이 그릴 때마다 새 객체를 넘겨도 같은 공간이면 같은 값으로 둔다. 그러지 않으면 프로젝트 화면이 2초마다 다시 그릴 때
    //    연 파일과 고치던 글이 처음으로 돌아간다
    const space = useMemo(() => given, [key]);
    const [listing, setListing] = useState<Listing>({ kind: "loading" });
    const [open, setOpen] = useState<Opened | null>(openPath === undefined ? null : { path: openPath });
    const [creating, setCreating] = useState<"file" | "link" | false>(false);
    const [error, setError] = useState<string | null>(null);
    const picker = useRef<HTMLInputElement>(null);
    const sharedFrom = open?.shared?.space;
    // ⚠ 공유받은 파일은 주인 공간에서 연다. 그릴 때마다 새 객체를 넘기면 연 파일과 고치던 글이 처음으로 돌아가므로 주인 공간이 같으면 같은 값으로 둔다
    const openSpace = useMemo(() => (sharedFrom === undefined ? space : (parseSpace(sharedFrom) ?? space)), [space, sharedFrom]);

    const reload = useCallback(async (): Promise<void> =>
    {
        const sent = await listSpace(space);

        setListing(sent.ok ? { kind: "ready", entries: sent.value } : sent.status === 404 ? { kind: "unreadable" } : { kind: "failed", error: sent.error });
    }, [space]);

    useEffect(() =>
    {
        setOpen(openPath === undefined ? null : { path: openPath });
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
        setOpen({ path });
        await reload();
    };

    const paste = async (url: string, title: string): Promise<void> =>
    {
        const saved = await saveLink(space, { url, ...(title === "" ? {} : { title }) });

        if (saved.kind === "failed")
        {
            setError(saved.error);

            return;
        }

        setError(saved.kind === "conflict" ? "같은 이름의 링크가 이미 있어서 그 링크를 열었어요." : null);
        setCreating(false);
        setOpen({ path: saved.path });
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
        setOpen({ path: file.name });
        await reload();
    };

    if (listing.kind === "unreadable")
    {
        return <EmptyState className={className} title="이 공간을 찾지 못했어요" description="지워졌거나 볼 수 없는 공간이에요." />;
    }

    const entries = listing.kind === "ready" ? listing.entries : [];
    const own = entries.filter((entry) => entry.shared === undefined);
    const shared = entries.flatMap((entry) => (entry.shared === undefined ? [] : [{ path: entry.path, shared: entry.shared }]));
    // ⚠ 정리기가 에이전트 공간에 쓰려던 글(`memory/.proposed/…`)을 열었으면 받아들이기 · 거절하기를 파일 위에 세운다
    const proposal = open?.shared === undefined ? own.find((entry) => entry.path === open?.path)?.meta?.proposal : undefined;
    const newFile = (
        <Button
            variant="ghost"
            size="sm"
            onClick={() =>
            {
                setError(null);
                setCreating("file");
            }}
        >
            <Plus data-icon="inline-start" aria-hidden />새 파일
        </Button>
    );

    return (
        <div data-slot="drive" className={cn("grid min-h-96 grid-cols-[minmax(12rem,16rem)_1fr] overflow-hidden", className)}>
            <nav aria-label="파일" className="flex min-h-0 flex-col gap-1 overflow-y-auto border-r border-border p-2 text-[length:var(--ui-text-sm)]">
                <div className="flex items-center justify-between pl-1.5">
                    <span className="font-medium text-muted-foreground">파일</span>
                    {readOnly === undefined
                        ? (
                            <span className="flex items-center">
                                <Button variant="ghost" size="icon-sm" aria-label="파일 올리기" title="파일 올리기" onClick={() => picker.current?.click()}><Upload aria-hidden /></Button>
                                <input ref={picker} type="file" hidden aria-label="올릴 파일" onChange={(event) => void upload(event)} />
                                <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    aria-label="링크 붙여 넣기"
                                    title="링크 붙여 넣기"
                                    onClick={() =>
                                    {
                                        setError(null);
                                        setCreating("link");
                                    }}
                                >
                                    <Link aria-hidden />
                                </Button>
                                {newFile}
                            </span>
                        )
                        : null}
                </div>
                {readOnly === undefined ? null : <p className="px-1.5 pb-1 text-muted-foreground">{readOnly}</p>}
                <FileTree
                    nodes={buildTree(own.map((entry) => entry.path))}
                    open={creating !== false || open?.shared !== undefined ? null : (open?.path ?? null)}
                    onOpen={(path) =>
                    {
                        setError(null);
                        setCreating(false);
                        setOpen({ path });
                    }}
                />
                {shared.length === 0
                    ? null
                    : (
                        <>
                            <span className="mt-3 pl-1.5 font-medium text-muted-foreground">공유받은 파일</span>
                            <ul aria-label="공유받은 파일" className="flex flex-col">
                                {shared.map((entry) =>
                                {
                                    const current = creating === false && open?.shared?.space === entry.shared.space && open.path === entry.path;

                                    return (
                                        <li key={`${entry.shared.space}:${entry.path}`}>
                                            <button
                                                type="button"
                                                className={`flex w-full items-center gap-1.5 rounded-md py-1 pr-2 pl-1.5 text-left hover:bg-muted/60 ${current ? "bg-muted font-medium" : ""}`}
                                                aria-current={current ? "true" : undefined}
                                                onClick={() =>
                                                {
                                                    setError(null);
                                                    setCreating(false);
                                                    setOpen(entry);
                                                }}
                                            >
                                                <Share className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                                                <span className="min-w-0 truncate">{entry.path}</span>
                                                <span className="ml-auto shrink-0 text-muted-foreground">{entry.shared.name}</span>
                                            </button>
                                        </li>
                                    );
                                })}
                            </ul>
                        </>
                    )}
            </nav>
            <div className="flex min-h-0 min-w-0 flex-col gap-3 overflow-y-auto p-4">
                {listing.kind === "failed" ? <p role="alert" className="text-destructive">{listing.error}</p> : null}
                {error === null ? null : <p role="alert" className="text-[length:var(--ui-text-sm)] text-destructive">{error}</p>}
                {creating === "link"
                    ? <LinkPaste onSave={paste} onClose={() => setCreating(false)} />
                    : creating === "file"
                    ? <FileEditor content="" submit="파일 만들기" onSave={create} onClose={() => setCreating(false)} />
                    : open !== null
                        ? (
                            <>
                                {proposal === undefined ? null : <MemoryApproval space={space} path={open.path} target={proposal.target} readOnly={readOnly !== undefined} onResolved={() => { setOpen(null); void reload(); }} />}
                                <FileView key={`${spaceParam(openSpace)}:${open.path}`} space={openSpace} path={open.path} {...(open.shared === undefined ? {} : { shared: open.shared })} onSaved={() => void reload()} />
                            </>
                        )
                        : listing.kind === "ready" && entries.length === 0
                            ? readOnly === undefined
                                ? <EmptyState className="m-auto" title="아직 파일이 없어요" description="새 파일을 만들어 첫 판을 저장해 보세요." action={newFile} />
                                : <EmptyState className="m-auto" title="아직 파일이 없어요" />
                            : listing.kind === "ready"
                                ? <p className="m-auto text-muted-foreground">왼쪽에서 파일을 골라 주세요.</p>
                                : null}
            </div>
        </div>
    );
}
