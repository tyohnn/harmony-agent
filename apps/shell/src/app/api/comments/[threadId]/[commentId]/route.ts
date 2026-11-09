import { editComment } from "@os-playground/kernel";

import { bodyOf, commentResponse } from "../../../_lib/comments";
import { asPerson } from "../../../_lib/kernel";

/** 제 댓글을 고친다(`PATCH { body }`, 2026-11-09, 2a). 남의 댓글은 403 이다 */
export const PATCH = asPerson(async (request, { params }: { params: Promise<{ threadId: string; commentId: string }> }, kernel): Promise<Response> =>
{
    const { threadId, commentId } = await params;
    const body = await bodyOf(request);

    return commentResponse(await editComment(threadId, commentId, { body: body.body }, kernel));
});
