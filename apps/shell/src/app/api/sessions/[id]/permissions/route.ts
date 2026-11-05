import { Option, Schema } from "effect";

import { answer } from "@os-playground/kernel";
import { Decision } from "@os-playground/session";

import { asPerson } from "../../../_lib/kernel";

/** 승인의 답을 넘긴다. 기다리는 물음이 없으면(이미 답했거나 세션이 없으면) 404 다 */
const Body = Schema.Struct({ requestId: Schema.String, decision: Decision });

export const POST = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const { id } = await params;
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "답의 모양이 맞지 않아요." }, { status: 400 });
    }

    return await answer(id, body.value.requestId, body.value.decision, kernel)
        ? new Response(null, { status: 204 })
        : Response.json({ error: "기다리는 물음이 없어요." }, { status: 404 });
});
