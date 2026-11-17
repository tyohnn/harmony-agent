"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "@os-playground/ui/components/button";
import { MessageSquare } from "@os-playground/ui/icons";

import { ErrorText } from "@/components/screen/ErrorText";
import { useNow } from "@/lib/useNow";

import { COMMENT_LABELS as LABELS, CommentInput, Floating } from "./CommentParts";
import { popoverAt, type Size } from "./commentPopover";
import { CommentsList } from "./CommentsList";
import { THREAD_SIZE, ThreadPopover } from "./CommentThread";
import type { WidgetHost } from "./WidgetStage";

/**
 * 화면 댓글의 프레임 쪽(2026-11-09, 2a). 프레임의 댓글 버튼(`CommentsToggle`)과 화면 위의 층(`CommentLayer`: 「댓글」 목록(`CommentsList`) · 새 댓글 칸 ·
 * 스레드 칸(`ThreadPopover`) · 「댓글 n개 더 보기」). 칸들이 함께 쓰는 조각은 `CommentParts` 에 있다.
 *
 * ⚠ 층은 화면이 선 칸(`StageFrameArea`) 위에 겹친다. 화면이 알린 사각형이 그 칸의 좌표라 칸의 위치를 그대로 쓴다(`popoverAt`).
 * ⚠ 문구와 위치는 클로드 아티팩트의 댓글 화면 사진(2026-11-09)을 따랐다. 「답글 남기기…」 · 「이 화면 / 모든 화면」은 우리 쪽에 맞춰 바꾼 문구다.
 */
const DRAFT_SIZE: Size = { width: 288, height: 132 };

/** 프레임의 댓글 버튼. 켜면 그 화면의 댓글 모드와 「댓글」 목록이 함께 열린다 */
export function CommentsToggle({ host, toolUseId }: { readonly host: WidgetHost; readonly toolUseId: string })
{
    const comments = host.comments;

    const watch = comments?.watch;

    // 이 화면이 서 있는 동안 무대가 댓글을 다시 읽게 알린다
    useEffect(() => watch?.(toolUseId), [watch, toolUseId]);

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

/**
 * 화면 위의 댓글 층. 화면이 선 칸과 같은 크기로 겹치고, 비어 있는 영역은 누름을 화면으로 흘린다.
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

    const watch = comments?.watch;

    // 이 화면이 서 있는 동안 무대가 댓글을 다시 읽게 알린다
    useEffect(() => watch?.(toolUseId), [watch, toolUseId]);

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
                <Floating at={popoverAt(draft.rect, area, DRAFT_SIZE)} size={DRAFT_SIZE} label={LABELS.draftRegion}>
                    <CommentInput label={LABELS.comment} sendLabel={LABELS.send} placeholder={LABELS.draft} agentName={comments.agentName} autoFocus onCancel={() => comments.setDraft(null)} onSubmit={comments.submit} />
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
