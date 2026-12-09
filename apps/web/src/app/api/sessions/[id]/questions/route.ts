import { Option, Schema } from "effect";

import { answerQuestion } from "@os-playground/kernel";
import { Answers } from "@os-playground/session";

import { asPerson } from "../../../_lib/kernel";

/**
 * 에이전트의 객관식 질문에 답한다. `answers` 를 비우면 건너뛴 것이다. 기다리는 질문이 없으면 404, 그 턴을 시작한 사람이 아니면 403 과
 * `reason: "not-starter"` 다. 승인(`../permissions`)과 같은 규칙이다.
 */
const Body = Schema.Struct({ requestId: Schema.String, answers: Schema.optionalKey(Answers) });

export const POST = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const { id } = await params;
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "답의 형식이 맞지 않아요." }, { status: 400 });
    }

    switch (await answerQuestion(id, body.value.requestId, body.value.answers, kernel))
    {
        case "answered":
            return new Response(null, { status: 204 });
        case "not-starter":
            return Response.json({ error: "이 메시지를 보낸 사람만 답할 수 있어요.", reason: "not-starter" }, { status: 403 });
        case "view-only":
            return Response.json({ error: "프로젝트를 만든 사람만 답할 수 있어요.", reason: "view-only" }, { status: 403 });
        case "missing":
            return Response.json({ error: "기다리는 질문이 없어요." }, { status: 404 });
    }
});
