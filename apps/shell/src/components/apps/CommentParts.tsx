"use client";

import { useState, type KeyboardEvent, type ReactNode } from "react";

import { completeMention, viaLabel, type WidgetAnchor, type WidgetComment, type WidgetThreadView } from "@os-playground/apps";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@os-playground/ui/components/alert-dialog";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Textarea } from "@os-playground/ui/components/textarea";
import { ArrowUp, Check, MoreHorizontal, Pencil, Trash } from "@os-playground/ui/icons";

import type { Size } from "./commentPopover";
import { WIDGET_LABELS } from "./labels";
import type { CommentsHost } from "./useWidgetComments";

/**
 * 화면 댓글의 칸들이 함께 쓰는 조각(2026-11-09, 2a): 얼굴 · 가리키는 위치 · 텍스트 칸 · 스레드의 손(해결 · 고치기 · 삭제) · 떠 있는 칸.
 *
 * ⚠ 고치기는 그 댓글을 쓴 사람에게만, 삭제는 스레드를 연 사람에게만 세운다. 판정은 커널이 다시 한다.
 * ⚠ 삭제는 답글까지 함께 삭제해 되돌릴 수 없으므로 확인을 받는다.
 */
export const COMMENT_LABELS = WIDGET_LABELS.comments;

const LABELS = COMMENT_LABELS;

const firstOf = (name: string): string => Array.from(name.trim())[0] ?? "?";

const FACE: Readonly<Record<WidgetComment["authorKind"], string>> = {
    person: "bg-secondary text-secondary-foreground",
    agent: "bg-primary text-primary-foreground",
};

/** 쓴 이의 얼굴. 사람과 에이전트(2b)의 색이 다르다 */
export function Face({ name, kind }: { readonly name: string; readonly kind: WidgetComment["authorKind"] })
{
    return (
        <span aria-hidden className={`inline-flex size-5 shrink-0 items-center justify-center rounded-full text-[length:var(--ui-text-xs)] font-semibold ${FACE[kind]}`}>
            {firstOf(name)}
        </span>
    );
}

/** 댓글을 쓴 이의 이름. 에이전트의 답은 「{에이전트} · {이름} 님이 호출해서」다(2b) */
export const authorLabel = (comment: WidgetThreadView["comments"][number]): string =>
    comment.authorKind === "agent" && comment.viaName !== undefined ? viaLabel(comment.authorName, comment.viaName) : comment.authorName;

/** 스레드가 가리키는 위치를 한 줄로. 점은 사람이 알 수 없는 좌표 대신 「화면의 한 곳」이다 */
export const anchorText = (anchor: WidgetAnchor): string =>
{
    switch (anchor.kind)
    {
        case "text":
            return anchor.text;
        case "element":
            return anchor.label || LABELS.somewhere;
        case "point":
            return LABELS.somewhere;
    }
};

/**
 * Enter 로 보내고 Shift+Enter 로 줄을 바꾸는 텍스트 칸. 이 세션의 에이전트(`agentName`)가 있으면 끝에 `@` 와 이름의 앞부분을 적었을 때
 * 그 이름을 채우는 버튼이 서고, Tab 으로도 채운다(2b).
 */
export function CommentInput({ label, sendLabel, placeholder, initial = "", agentName, onSubmit, onCancel, autoFocus = false }: {
    readonly label: string;
    readonly sendLabel: string;
    readonly placeholder?: string;
    readonly initial?: string;
    readonly agentName?: string | undefined;
    readonly onSubmit: (body: string) => Promise<boolean>;
    readonly onCancel?: () => void;
    readonly autoFocus?: boolean;
})
{
    const [body, setBody] = useState(initial);
    const [busy, setBusy] = useState(false);
    const completed = agentName === undefined ? undefined : completeMention(body, agentName);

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

        if (event.key === "Tab" && !event.shiftKey && completed !== undefined)
        {
            event.preventDefault();
            setBody(completed);
        }

        if (event.key === "Escape")
        {
            onCancel?.();
        }
    };

    return (
        <div className="flex flex-col gap-2">
            {completed === undefined || agentName === undefined
                ? null
                : (
                    <div role="group" aria-label={LABELS.suggest} className="flex">
                        <Button variant="outline" size="xs" onMouseDown={(event) => event.preventDefault()} onClick={() => setBody(completed)}>@{agentName}</Button>
                    </div>
                )}
            <Textarea aria-label={label} {...(placeholder === undefined ? {} : { placeholder })} value={body} autoFocus={autoFocus} rows={2} onChange={(event) => setBody(event.target.value)} onKeyDown={keyDown} />
            <div className="flex items-center justify-end gap-1">
                {onCancel === undefined ? null : <Button variant="ghost" size="xs" onClick={onCancel}>{LABELS.close}</Button>}
                <Button size="icon-xs" aria-label={sendLabel} disabled={body.trim() === "" || busy} onClick={() => void submit()}><ArrowUp aria-hidden /></Button>
            </div>
        </div>
    );
}

/** 스레드 하나의 손: 해결과 ⋯(고치기 · 삭제). 삭제는 확인을 받는다 */
export function ThreadActions({ comments, thread, onEdit }: { readonly comments: CommentsHost; readonly thread: WidgetThreadView; readonly onEdit?: () => void })
{
    const [removing, setRemoving] = useState(false);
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
                            {mine ? <DropdownMenuItem variant="destructive" onClick={() => setRemoving(true)}><Trash aria-hidden />{LABELS.remove}</DropdownMenuItem> : null}
                        </DropdownMenuContent>
                    </DropdownMenu>
                )
                : null}
            <AlertDialog open={removing} onOpenChange={setRemoving}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{LABELS.removeTitle}</AlertDialogTitle>
                        <AlertDialogDescription>{LABELS.removeBody}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{LABELS.close}</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            onClick={() =>
                            {
                                setRemoving(false);
                                void comments.remove(thread.id);
                            }}
                        >
                            {LABELS.removeConfirm}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </span>
    );
}

export interface Spot
{
    readonly left: number;
    readonly top: number;
}

/** 화면 위에 떠 있는 칸. 선택한 위치 옆에 선다(`popoverAt`) */
export function Floating({ at, size, label, children }: { readonly at: Spot; readonly size: Size; readonly label: string; readonly children: ReactNode })
{
    return (
        <section aria-label={label} style={{ left: at.left, top: at.top, width: size.width, maxHeight: size.height }} className="pointer-events-auto absolute flex flex-col gap-2 overflow-y-auto rounded-lg border border-border bg-popover p-3 text-[length:var(--ui-text-sm)] text-popover-foreground shadow-lg">
            {children}
        </section>
    );
}
