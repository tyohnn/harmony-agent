import { deleteThread, resolveThread } from "@os-playground/kernel";

import { bodyOf, commentResponse } from "../../_lib/comments";
import { asPerson } from "../../_lib/kernel";

/**
 * 스레드 하나(2026-11-09, 2a). `PATCH { resolved }` 는 해결하거나 다시 열고(그 세션을 보는 누구나), `DELETE` 는 스레드를 삭제한다(연 사람만, 남이면 403).
 */
export const PATCH = asPerson(async (request, { params }: { params: Promise<{ threadId: string }> }, kernel): Promise<Response> =>
{
    const { threadId } = await params;
    const body = await bodyOf(request);

    return typeof body.resolved === "boolean"
        ? commentResponse(await resolveThread(threadId, body.resolved, kernel))
        : Response.json({ error: "해결할지 다시 열지 알려 주세요." }, { status: 400 });
});

export const DELETE = asPerson(async (_request, { params }: { params: Promise<{ threadId: string }> }, kernel): Promise<Response> =>
{
    const { threadId } = await params;

    return commentResponse(await deleteThread(threadId, kernel));
});
