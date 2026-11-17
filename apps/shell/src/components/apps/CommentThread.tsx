"use client";

import { useState } from "react";

import type { WidgetThreadView } from "@os-playground/apps";
import { Button } from "@os-playground/ui/components/button";
import { Pencil, X } from "@os-playground/ui/icons";

import { ErrorText } from "@/components/screen/ErrorText";
import { ago } from "@/lib/format";

import { anchorText, authorLabel, COMMENT_LABELS as LABELS, CommentInput, Face, Floating, ThreadActions, type Spot } from "./CommentParts";
import type { Size } from "./commentPopover";
import type { CommentsHost } from "./useWidgetComments";

/** 스레드 칸의 크기. 칸의 위치를 정할 때(`popoverAt`) 쓴다 */
export const THREAD_SIZE: Size = { width: 320, height: 360 };

/**
 * 스레드 칸(2026-11-09, 2a): 가리키는 위치 · 댓글들 · 답글 칸. 핀을 누르거나 「댓글」 목록의 줄을 누르면 선다.
 *
 * ⚠ 첫 댓글은 스레드의 ⋯ 에서, 답글은 그 줄의 연필에서 고친다. 둘 다 쓴 사람에게만 선다.
 * ⚠ 이 세션의 에이전트를 멘션한 스레드는 그 세션의 턴이 실행되는 동안 「…가 답하는 중이에요」를, 끝났는데 답이 없으면 「…가 답하지 못했어요」를 세우고, 답은 「{에이전트} · {이름} 님이 호출해서」로 선다(2b).
 */
export function ThreadPopover({ comments, thread, at, now }: { readonly comments: CommentsHost; readonly thread: WidgetThreadView; readonly at: Spot; readonly now: number })
{
    const [editing, setEditing] = useState<string | null>(null);
    const firstId = thread.comments[0]?.id;

    return (
        <Floating at={at} size={THREAD_SIZE} label={LABELS.thread}>
            <div className="flex items-start gap-2">
                <p className="min-w-0 flex-1 truncate border-l-2 border-border pl-2 text-muted-foreground">{anchorText(thread.anchor)}</p>
                <ThreadActions comments={comments} thread={thread} onEdit={() => setEditing(firstId ?? null)} />
                <Button variant="ghost" size="icon-xs" aria-label={LABELS.close} onClick={() => comments.open(null)}><X aria-hidden /></Button>
            </div>
            <ol className="flex flex-col gap-3">
                {thread.comments.map((comment) => (
                    <li key={comment.id} className="flex flex-col gap-1">
                        <span className="flex items-center gap-2">
                            <Face name={comment.authorName} kind={comment.authorKind} />
                            <span className="font-medium">{authorLabel(comment)}</span>
                            <span className="text-muted-foreground">{ago(comment.createdAt, now)}{comment.editedAt === undefined ? "" : ` · ${LABELS.edited}`}</span>
                            {comment.authorId === comments.viewer && editing !== comment.id && comment.id !== firstId
                                ? <Button variant="ghost" size="icon-xs" className="ml-auto" aria-label={LABELS.edit} onClick={() => setEditing(comment.id)}><Pencil aria-hidden /></Button>
                                : null}
                        </span>
                        {editing === comment.id
                            ? (
                                <CommentInput
                                    label={LABELS.editField}
                                    sendLabel={LABELS.save}
                                    initial={comment.body}
                                    autoFocus
                                    onCancel={() => setEditing(null)}
                                    onSubmit={async (body) =>
                                    {
                                        const ok = await comments.edit(thread.id, comment.id, body);

                                        if (ok)
                                        {
                                            setEditing(null);
                                        }

                                        return ok;
                                    }}
                                />
                            )
                            : <p className="whitespace-pre-wrap break-words">{comment.body}</p>}
                    </li>
                ))}
            </ol>
            {comments.waiting(thread) && comments.agentName !== undefined
                ? <p role="status" className="text-muted-foreground">{LABELS.answering(comments.agentName)}</p>
                : null}
            {comments.unanswered(thread) && comments.agentName !== undefined
                ? <ErrorText size="sm">{LABELS.answerFailed(comments.agentName)}</ErrorText>
                : null}
            {comments.error === null ? null : <ErrorText size="sm">{comments.error}</ErrorText>}
            <CommentInput label={LABELS.reply} sendLabel={LABELS.sendReply} placeholder={LABELS.replyPlaceholder} agentName={comments.agentName} onSubmit={(body) => comments.reply(thread.id, body)} />
        </Floating>
    );
}
