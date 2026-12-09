import { Schema } from "effect";

import { decideListing } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/** 심사. 본문 `{ status: "published" | "rejected", reason? }`. 거절에는 이유가 있어야 한다(400). 심사자가 아니면 403, 이미 정했으면 409 */
const Body = Schema.Struct({ status: Schema.Literals(["published", "rejected"]), reason: Schema.optionalKey(Schema.String) });

export const POST = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const parsed = Schema.decodeUnknownOption(Body)(await request.json().catch(() => undefined));

    if (parsed._tag === "None")
    {
        return Response.json({ error: "게시하거나 거절해 주세요." }, { status: 400 });
    }

    const decided = await decideListing((await params).id, { status: parsed.value.status, ...(parsed.value.reason === undefined ? {} : { reason: parsed.value.reason }) }, kernel);

    return decided.ok ? Response.json({ status: decided.value.status }) : Response.json({ error: decided.reason }, { status: decided.status });
});
