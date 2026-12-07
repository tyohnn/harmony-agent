import { Option, Schema } from "effect";

import { answer } from "@os-playground/kernel";
import { Decision } from "@os-playground/session";

import { asPerson } from "../../../_lib/kernel";

/**
 * 승인의 답을 넘긴다. 기다리는 질문이 없으면(이미 답했거나 세션이 없으면) 404 다. 그 턴을 시작한 사람이 아니면 403 과
 * `reason: "not-starter"` 다(12b). 공유 스레드의 승인은 그 턴을 시작한 사람만 한다. 다른 사람이 만든 프로젝트의 세션이면 403 과
 * `reason: "view-only"` 다(2026-11-18). 프로젝트의 승인은 만든 사람만 한다.
 */
const Body = Schema.Struct({ requestId: Schema.String, decision: Decision });

export const POST = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const { id } = await params;
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "답의 형식이 맞지 않아요." }, { status: 400 });
    }

    switch (await answer(id, body.value.requestId, body.value.decision, kernel))
    {
        case "answered":
            return new Response(null, { status: 204 });
        case "not-starter":
            return Response.json({ error: "이 메시지를 보낸 사람만 승인할 수 있어요.", reason: "not-starter" }, { status: 403 });
        case "view-only":
            return Response.json({ error: "프로젝트를 만든 사람만 승인할 수 있어요.", reason: "view-only" }, { status: 403 });
        case "missing":
            return Response.json({ error: "기다리는 질문이 없어요." }, { status: 404 });
    }
});
