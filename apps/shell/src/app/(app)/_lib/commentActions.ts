"use server";

import { Schema } from "effect";
import { refresh } from "next/cache";

import type { WidgetAnchor, WidgetThreadView } from "@os-playground/apps";

import { PATCH as editPatch } from "@/app/api/comments/[threadId]/[commentId]/route";
import { POST as replyPost } from "@/app/api/comments/[threadId]/replies/route";
import { DELETE as threadDelete, PATCH as resolvePatch } from "@/app/api/comments/[threadId]/route";
import { POST as openPost } from "@/app/api/sessions/[id]/comments/route";
import { threadOf } from "@/lib/commentsApi";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";

import { readRoute } from "./route";

/**
 * 앱 화면 댓글의 바꾸기(Server Action, 2026-11-12). 스레드 열기 · 답글 · 고치기 · 해결과 다시 열기 · 삭제하기가 화면의 `useWidgetComments` 에서 호출한다
 * (`.claude/rules/data-fetching.md`).
 *
 * ⚠ **액션도 공개된 진입점이다.** 커널을 바로 호출하지 않고 창구의 처리기를 그대로 호출한다(`readRoute`). 관문 · 몸의 검증(고정점 · 본문의 길이) · 커널의 판정(볼 수 있는 세션 ·
 *    채널의 구성원 · 쓴 사람) · 오류 문구가 창구와 한 길이다. 고정점은 브라우저가 보낸 값이라 창구가 도메인의 `readAnchor` 로 다시 읽는다.
 * ⚠ 끝나면(실패해도) 서버가 세션 화면을 다시 그려 스레드 목록을 맞춘다(`refresh()`). 그사이 다른 사람이 바꿨을 수 있다. 다른 사람의 화면은 세션 단위 신호가 맞춘다
 *    (`GET /api/sessions/[id]/comments/changes`).
 */
const FAILED = "댓글을 반영하지 못했어요. 잠시 뒤 다시 시도해 주세요.";

/** 창구가 돌려준 스레드를 읽는다. 모양이 다르면 실패다 */
const threadSent = (sent: Sent<unknown>): Sent<WidgetThreadView> =>
{
    if (!sent.ok)
    {
        return sent;
    }

    const thread = threadOf(sent.value);

    return thread === undefined ? { ok: false, status: 502, error: FAILED } : { ok: true, value: thread };
};

/** 그 세션의 화면 한 위치에 스레드를 연다 */
export async function openThreadAction(sessionId: string, input: { readonly toolUseId: string; readonly anchor: WidgetAnchor; readonly body: string }): Promise<Sent<WidgetThreadView>>
{
    const sent = threadSent(await readRoute(Schema.Unknown, openPost, paths.sessionCommentsApi(sessionId), { method: "POST", params: { id: sessionId }, body: input }));

    refresh();

    return sent;
}

/** 스레드에 답한다 */
export async function replyThreadAction(threadId: string, body: string): Promise<Sent<WidgetThreadView>>
{
    const sent = threadSent(await readRoute(Schema.Unknown, replyPost, paths.commentRepliesApi(threadId), { method: "POST", params: { threadId }, body: { body } }));

    refresh();

    return sent;
}

/** 제 댓글을 고친다. 남의 댓글은 403 이다 */
export async function editCommentAction(threadId: string, commentId: string, body: string): Promise<Sent<WidgetThreadView>>
{
    const sent = threadSent(await readRoute(Schema.Unknown, editPatch, paths.commentApi(threadId, commentId), { method: "PATCH", params: { threadId, commentId }, body: { body } }));

    refresh();

    return sent;
}

/** 스레드를 해결하거나 다시 연다 */
export async function resolveThreadAction(threadId: string, resolved: boolean): Promise<Sent<WidgetThreadView>>
{
    const sent = threadSent(await readRoute(Schema.Unknown, resolvePatch, paths.commentThreadApi(threadId), { method: "PATCH", params: { threadId }, body: { resolved } }));

    refresh();

    return sent;
}

/** 스레드를 삭제한다. 첫 댓글을 쓴 사람만 삭제한다(남이면 403) */
export async function deleteThreadAction(threadId: string): Promise<Sent<true>>
{
    const sent = await readRoute(Schema.Unknown, threadDelete, paths.commentThreadApi(threadId), { method: "DELETE", params: { threadId } });

    refresh();

    return sent.ok ? { ok: true, value: true } : sent;
}
