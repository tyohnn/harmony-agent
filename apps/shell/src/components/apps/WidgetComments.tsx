"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import type { WidgetAnchor, WidgetThreadView } from "@os-playground/apps";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Textarea } from "@os-playground/ui/components/textarea";
import { ArrowUp, Check, Filter, MessageSquare, MoreHorizontal, Pencil, Trash, X } from "@os-playground/ui/icons";

import { ErrorText } from "@/components/screen/ErrorText";
import { ago } from "@/lib/format";
import { useNow } from "@/lib/useNow";

import { popoverAt, type Size } from "./commentPopover";
import { WIDGET_LABELS } from "./labels";
import type { CommentsHost } from "./useWidgetComments";
import type { WidgetHost } from "./WidgetStage";

/**
 * 화면 댓글의 조각(2026-11-09, 2a). 틀의 댓글 단추(`CommentsToggle`), 화면 위의 층(`CommentLayer`: 「전체 댓글」 · 새 댓글 칸 · 스레드 칸 · 「댓글 더 보기 n」).
 *
 * ⚠ 층은 화면이 선 칸(`StageFrameArea`) 위에 겹친다. 화면이 알린 사각형이 그 칸의 좌표라 칸의 자리를 그대로 쓴다(`popoverAt`).
 * ⚠ 고치기는 그 댓글을 쓴 사람에게만, 스레드 삭제는 스레드를 연 사람에게만 세운다. 판정은 커널이 다시 한다.
 * ⚠ 글과 자리는 클로드 아티팩트의 댓글 화면 사진(2026-11-09)을 따랐다. 「답글 남기기…」 · 「현재 화면 / 모든 화면」은 우리 쪽에 맞춰 바꾼 글이다.
 */
const LABELS = WIDGET_LABELS.comments;

const DRAFT_SIZE: Size = { width: 288, height: 132 };
const THREAD_SIZE: Size = { width: 320, height: 360 };

/** 틀의 댓글 단추. 켜면 그 화면의 댓글 모드와 「전체 댓글」이 함께 열린다 */
export function CommentsToggle({ host, toolUseId }: { readonly host: WidgetHost; readonly toolUseId: string })
{
    const comments = host.comments;

    if (comments === undefined)
    {
        return null;
    }

    const on = comments.modeOf(toolUseId);

    return (
        <Button variant={on ? "secondary" : "ghost"} size="icon-xs" aria-label={LABELS.toggle} aria-pressed={on} data-slot="comments-toggle" onClick={() => comments.toggle(toolUseId)}>
            <MessageSquare aria-hidden />
        </Button>
    );
}

const firstOf = (name: string): string => Array.from(name.trim())[0] ?? "?";

function Face({ name, agent }: { readonly name: string; readonly agent: boolean })
{
    return (
        <span aria-hidden className={`inline-flex size-5 shrink-0 items-center justify-center rounded-full text-[length:var(--ui-text-xs)] font-semibold ${agent ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground"}`}>
            {firstOf(name)}
        </span>
    );
}

/** 스레드가 가리키는 자리를 한 줄로 */
const anchorText = (anchor: WidgetAnchor): string =>
{
    switch (anchor.kind)
    {
        case "text":
            return anchor.text;
        case "element":
            return anchor.label || anchor.ref;
        case "point":
            return `${LABELS.unknownSpot} · ${anchor.x}%, ${anchor.y}%`;
    }
};

/** Enter 로 보내고 Shift+Enter 로 줄을 바꾸는 글 칸 */
function CommentInput({ placeholder, label, initial = "", onSubmit, onCancel, autoFocus = false }: {
    readonly placeholder: string;
    readonly label: string;
    readonly initial?: string;
    readonly onSubmit: (body: string) => Promise<boolean>;
    readonly onCancel?: () => void;
    readonly autoFocus?: boolean;
})
{
    const [body, setBody] = useState(initial);
    const [busy, setBusy] = useState(false);

    const submit = async (): Promise<void> =>
    {
        if (body.trim() === "" || busy)
        {
            return;
        }

        setBusy(true);

        const ok = await onSubmit(body);

        setBusy(false);

        if (ok)
        {
            setBody("");
        }
    };

    const keyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void =>
    {
        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing)
        {
            event.preventDefault();
            void submit();
        }

        if (event.key === "Escape")
        {
            onCancel?.();
        }
    };

    return (
        <div className="flex flex-col gap-2">
            <Textarea aria-label={label} placeholder={placeholder} value={body} autoFocus={autoFocus} rows={2} onChange={(event) => setBody(event.target.value)} onKeyDown={keyDown} />
            <div className="flex items-center justify-end gap-1">
                {onCancel === undefined ? null : <Button variant="ghost" size="xs" onClick={onCancel}>{LABELS.cancel}</Button>}
                <Button size="icon-xs" aria-label={LABELS.send} disabled={body.trim() === "" || busy} onClick={() => void submit()}><ArrowUp aria-hidden /></Button>
            </div>
        </div>
    );
}

/** 스레드 하나의 손: 해결과 ⋯(편집 · 스레드 삭제) */
function ThreadActions({ comments, thread, onEdit }: { readonly comments: CommentsHost; readonly thread: WidgetThreadView; readonly onEdit?: () => void })
{
    const resolved = thread.resolvedAt !== undefined;
    const mine = thread.createdBy === comments.viewer;
    const first = thread.comments[0];
    const editable = onEdit !== undefined && first !== undefined && first.authorKind === "person" && first.authorId === comments.viewer;

    return (
        <span className="flex shrink-0 items-center gap-0.5">
            <Button variant="ghost" size="icon-xs" aria-label={resolved ? LABELS.reopen : LABELS.resolve} onClick={() => void comments.resolve(thread.id, !resolved)}><Check aria-hidden /></Button>
            {editable || mine
                ? (
                    <DropdownMenu>
                        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-xs" aria-label={LABELS.more} />}><MoreHorizontal aria-hidden /></DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            {editable ? <DropdownMenuItem onClick={onEdit}><Pencil aria-hidden />{LABELS.edit}</DropdownMenuItem> : null}
                            {mine ? <DropdownMenuItem variant="destructive" onClick={() => void comments.remove(thread.id)}><Trash aria-hidden />{LABELS.remove}</DropdownMenuItem> : null}
                        </DropdownMenuContent>
                    </DropdownMenu>
                )
                : null}
        </span>
    );
}

function Floating({ at, size, label, children }: { readonly at: { readonly left: number; readonly top: number }; readonly size: Size; readonly label: string; readonly children: ReactNode })
{
    return (
        <section aria-label={label} style={{ left: at.left, top: at.top, width: size.width, maxHeight: size.height }} className="pointer-events-auto absolute flex flex-col gap-2 overflow-y-auto rounded-lg border border-border bg-popover p-3 text-[length:var(--ui-text-sm)] text-popover-foreground shadow-lg">
            {children}
        </section>
    );
}

/** 스레드 칸: 가리키는 자리 · 댓글들 · 답글 칸 */
function ThreadPopover({ comments, thread, at, now }: { readonly comments: CommentsHost; readonly thread: WidgetThreadView; readonly at: { readonly left: number; readonly top: number }; readonly now: number })
{
    const [editing, setEditing] = useState<string | null>(null);

    return (
        <Floating at={at} size={THREAD_SIZE} label={LABELS.thread}>
            <div className="flex items-start gap-2">
                <p className="min-w-0 flex-1 truncate border-l-2 border-border pl-2 text-muted-foreground">{anchorText(thread.anchor)}</p>
                <ThreadActions comments={comments} thread={thread} onEdit={() => setEditing(thread.comments[0]?.id ?? null)} />
                <Button variant="ghost" size="icon-xs" aria-label={LABELS.close} onClick={() => comments.open(null)}><X aria-hidden /></Button>
            </div>
            <ol className="flex flex-col gap-3">
                {thread.comments.map((comment) => (
                    <li key={comment.id} className="flex flex-col gap-1">
                        <span className="flex items-center gap-2">
                            <Face name={comment.authorName} agent={comment.authorKind === "agent"} />
                            <span className="font-medium">{comment.authorName}</span>
                            <span className="text-muted-foreground">{ago(comment.createdAt, now)}{comment.editedAt === undefined ? "" : ` · ${LABELS.edited}`}</span>
                            {comment.authorId === comments.viewer && editing !== comment.id && comment.id !== thread.comments[0]?.id
                                ? <Button variant="ghost" size="icon-xs" className="ml-auto" aria-label={LABELS.edit} onClick={() => setEditing(comment.id)}><Pencil aria-hidden /></Button>
                                : null}
                        </span>
                        {editing === comment.id
                            ? <CommentInput placeholder={LABELS.reply} label={LABELS.edit} initial={comment.body} autoFocus onCancel={() => setEditing(null)} onSubmit={async (body) => ((await comments.edit(thread.id, comment.id, body)) ? (setEditing(null), true) : false)} />
                            : <p className="whitespace-pre-wrap break-words">{comment.body}</p>}
                    </li>
                ))}
            </ol>
            {comments.error === null ? null : <ErrorText size="sm">{comments.error}</ErrorText>}
            <CommentInput placeholder={LABELS.reply} label={LABELS.reply} onSubmit={(body) => comments.reply(thread.id, body)} />
        </Floating>
    );
}

/** 「전체 댓글」. 화면 오른쪽 위에 선다 */
function CommentsList({ comments, toolUseId, now }: { readonly comments: CommentsHost; readonly toolUseId: string; readonly now: number })
{
    const threads = comments.listFor(toolUseId);
    const { filter } = comments;

    return (
        <section aria-label={LABELS.title} data-slot="comments-list" className="pointer-events-auto absolute top-2 right-2 flex max-h-[70%] w-80 flex-col rounded-lg border border-border bg-popover text-[length:var(--ui-text-sm)] text-popover-foreground shadow-lg">
            <header className="flex items-center gap-1 px-3 py-2">
                <h2 className="font-medium">{LABELS.title}</h2>
                <span className="ml-auto" />
                <DropdownMenu>
                    <DropdownMenuTrigger render={<Button variant="ghost" size="icon-xs" aria-label={LABELS.filter} />}><Filter aria-hidden /></DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                        <DropdownMenuRadioGroup value={filter.scope} onValueChange={(scope) => comments.setFilter({ ...filter, scope: scope === "session" ? "session" : "widget" })}>
                            <DropdownMenuRadioItem value="widget">{LABELS.thisScreen}</DropdownMenuRadioItem>
                            <DropdownMenuRadioItem value="session">{LABELS.allScreens}</DropdownMenuRadioItem>
                        </DropdownMenuRadioGroup>
                        <DropdownMenuSeparator />
                        <DropdownMenuCheckboxItem checked={filter.showResolved} onCheckedChange={(checked) => comments.setFilter({ ...filter, showResolved: checked })}>{LABELS.showResolved}</DropdownMenuCheckboxItem>
                    </DropdownMenuContent>
                </DropdownMenu>
                <Button variant="ghost" size="icon-xs" aria-label={LABELS.close} onClick={() => comments.toggle(toolUseId)}><X aria-hidden /></Button>
            </header>
            {threads.length === 0
                ? <p className="px-3 pb-3 text-muted-foreground">{LABELS.empty}</p>
                : (
                    <ul className="flex flex-col overflow-y-auto pb-1">
                        {threads.map((thread) =>
                        {
                            const first = thread.comments[0];

                            return first === undefined ? null : (
                                <li key={thread.id} data-resolved={thread.resolvedAt === undefined ? "false" : "true"} className="group mx-1 flex flex-col gap-1 rounded-md px-2 py-2 hover:bg-accent">
                                    <span className="flex items-center gap-2">
                                        <Face name={first.authorName} agent={first.authorKind === "agent"} />
                                        <span className="font-medium">{first.authorName}</span>
                                        <span className="text-muted-foreground">{ago(first.createdAt, now)}</span>
                                        <span className="ml-auto opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"><ThreadActions comments={comments} thread={thread} /></span>
                                    </span>
                                    <button type="button" className="text-left" onClick={() => comments.open({ threadId: thread.id, toolUseId: thread.toolUseId })}>
                                        <span className="line-clamp-2 break-words">{first.body}</span>
                                        {thread.comments.length > 1 ? <span className="mt-1 block text-muted-foreground">{LABELS.replies(thread.comments.length - 1)}</span> : null}
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                )}
        </section>
    );
}

/**
 * 화면 위의 댓글 층. 화면이 선 칸과 같은 크기로 겹치고, 비어 있는 자리는 누름을 화면으로 흘린다.
 */
export function CommentLayer({ host, toolUseId }: { readonly host: WidgetHost; readonly toolUseId: string })
{
    const layer = useRef<HTMLDivElement>(null);
    const [area, setArea] = useState<Size>({ width: 0, height: 0 });
    const comments = host.comments;
    const now = useNow(60_000, comments !== undefined) ?? 0;

    useEffect(() =>
    {
        const target = layer.current;

        if (target === null)
        {
            return;
        }

        const measure = (): void => setArea({ width: target.clientWidth, height: target.clientHeight });
        const observer = new ResizeObserver(measure);

        observer.observe(target);
        measure();

        return () => observer.disconnect();
    }, []);

    if (comments === undefined)
    {
        return null;
    }

    const on = comments.modeOf(toolUseId);
    const draft = comments.draft?.toolUseId === toolUseId ? comments.draft : null;
    const opened = comments.opened?.toolUseId === toolUseId ? comments.opened : null;
    const thread = opened === null ? undefined : comments.thread(opened.threadId);
    const hidden = comments.offscreenOf(toolUseId);
    const fallback = { left: Math.max(8, area.width - THREAD_SIZE.width - 8), top: 8, width: 0, height: 0 };

    return (
        <div ref={layer} data-slot="comment-layer" className="pointer-events-none absolute inset-0">
            {on && opened === null ? <CommentsList comments={comments} toolUseId={toolUseId} now={now} /> : null}
            {draft === null ? null : (
                <Floating at={popoverAt(draft.rect, area, DRAFT_SIZE)} size={DRAFT_SIZE} label={LABELS.draft}>
                    <CommentInput placeholder={LABELS.draft} label={LABELS.draft} autoFocus onCancel={() => comments.setDraft(null)} onSubmit={comments.submit} />
                    {comments.error === null ? null : <ErrorText size="sm">{comments.error}</ErrorText>}
                </Floating>
            )}
            {thread === undefined || opened === null ? null : <ThreadPopover comments={comments} thread={thread} now={now} at={popoverAt(opened.rect ?? fallback, area, THREAD_SIZE)} />}
            {hidden > 0
                ? (
                    <Button variant="secondary" size="xs" className="pointer-events-auto absolute bottom-3 left-1/2 -translate-x-1/2" onClick={() => (on ? undefined : comments.toggle(toolUseId))}>
                        {LABELS.morePins(hidden)}
                    </Button>
                )
                : null}
        </div>
    );
}
