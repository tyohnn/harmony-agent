import { sendNow, unqueue } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";
import { viewOnlyResponse } from "../../../../_lib/viewOnly";

/**
 * 대기열의 말 하나. POST 는 「지금 보내기」(실행되는 턴을 멈추고 바로 보낸다), DELETE 는 대기열에서 제거다.
 * 다른 사람이 만든 프로젝트의 세션이면 403 · `reason: "view-only"` 다(2026-11-18).
 */
type Params = { params: Promise<{ id: string; queueId: string }> };

const answer = (done: boolean | "view-only"): Response =>
{
    if (done === "view-only")
    {
        return viewOnlyResponse("대기열을 바꿀");
    }

    return done ? new Response(null, { status: 204 }) : Response.json({ error: "대기열에 그 메시지가 없어요." }, { status: 404 });
};

export const POST = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    const { id, queueId } = await params;

    return answer(await sendNow(id, queueId, kernel));
});

export const DELETE = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    const { id, queueId } = await params;

    return answer(await unqueue(id, queueId, kernel));
});
