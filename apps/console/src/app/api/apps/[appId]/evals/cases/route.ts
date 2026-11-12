import { Option, Schema } from "effect";

import { addEvalCase } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";

/**
 * 평가 케이스 담기(7d-4). 손으로 적은 것(`source: "manual"`)과 공유된 대화에서 선택한 것(`"message"`)을 받는다. 같은 말이면 409, 칸이 틀리면 400 이다.
 */
type Params = { params: Promise<{ appId: string }> };

const Source = Schema.Struct({ source: Schema.optionalKey(Schema.Literals(["manual", "message"])) });

export const POST = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const body: unknown = await request.json().catch(() => null);
    const source = Schema.decodeUnknownOption(Source)(body);
    const added = await addEvalCase((await params).appId, body, Option.isSome(source) ? source.value.source ?? "manual" : "manual", kernel);

    return added.ok ? Response.json(added.evalCase, { status: 201 }) : Response.json({ error: added.reason }, { status: added.status });
});
