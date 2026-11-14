import { sendMessage } from "@os-playground/kernel";

import { readMessage, toOutgoing } from "@/lib/messageBody";

import { asPerson } from "../../../_lib/kernel";

/** 세션에 이어 말한다. 실행되는 턴이 있으면 대기열에 서고(202 · queued), 세션이 없으면 404 다 */
export const POST = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const { id } = await params;
    const body = await readMessage(request);

    if (body === undefined)
    {
        return Response.json({ error: "보낼 메시지를 적어 주세요." }, { status: 400 });
    }

    const result = await sendMessage(id, toOutgoing(body), kernel);

    return result === "missing" ? Response.json({ error: "세션이 없어요." }, { status: 404 }) : Response.json({ result }, { status: 202 });
});
