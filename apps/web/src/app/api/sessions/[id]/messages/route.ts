import { sendMessage } from "@os-playground/kernel";

import { readMessage, toOutgoing } from "@/lib/messageBody";

import { asPerson } from "../../../_lib/kernel";

/**
 * 세션에 이어 말한다. 실행되는 턴이 있으면 대기열에 서고(202 · queued), 세션이 없으면 404 다. 다른 사람이 만든 프로젝트의 세션이면 403 과
 * `reason: "view-only"` 다(2026-11-18)
 */
export const POST = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const { id } = await params;
    const body = await readMessage(request);

    if (body === undefined)
    {
        return Response.json({ error: "보낼 메시지를 적어 주세요." }, { status: 400 });
    }

    const result = await sendMessage(id, toOutgoing(body), kernel);

    switch (result)
    {
        case "missing":
            return Response.json({ error: "세션이 없어요." }, { status: 404 });
        case "view-only":
            return Response.json({ error: "프로젝트를 만든 사람만 메시지를 보낼 수 있어요.", reason: "view-only" }, { status: 403 });
        case "sent":
        case "queued":
            return Response.json({ result }, { status: 202 });
    }
});
