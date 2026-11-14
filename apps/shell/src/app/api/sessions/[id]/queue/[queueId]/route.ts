import { sendNow, unqueue } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";

/** 대기열의 말 하나. POST 는 「지금 보내기」(실행되는 턴을 멈추고 바로 보낸다), DELETE 는 대기열에서 제거다 */
type Params = { params: Promise<{ id: string; queueId: string }> };

export const POST = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    const { id, queueId } = await params;

    return await sendNow(id, queueId, kernel) ? new Response(null, { status: 204 }) : Response.json({ error: "대기열에 그 메시지가 없어요." }, { status: 404 });
});

export const DELETE = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    const { id, queueId } = await params;

    return await unqueue(id, queueId, kernel) ? new Response(null, { status: 204 }) : Response.json({ error: "대기열에 그 메시지가 없어요." }, { status: 404 });
});
