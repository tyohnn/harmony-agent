import { replyThread } from "@os-playground/kernel";

import { bodyOf, commentResponse } from "../../../_lib/comments";
import { asPerson } from "../../../_lib/kernel";

/** 스레드에 답한다(`POST { body }`, 2026-11-09, 2a). 볼 수 없는 세션의 스레드는 404 다 */
export const POST = asPerson(async (request, { params }: { params: Promise<{ threadId: string }> }, kernel): Promise<Response> =>
{
    const { threadId } = await params;
    const body = await bodyOf(request);

    return commentResponse(await replyThread(threadId, { body: body.body }, kernel), 201);
});
