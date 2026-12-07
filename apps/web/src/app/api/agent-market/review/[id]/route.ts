import { Schema } from "effect";

import { decideMarketListing } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";
import { ownMarketRow } from "../../../_lib/marketRow";

/**
 * 마켓 게시본의 심사(2026-11-23). 본문 `{ review: "approved" | "rejected", reason? }`. 심사 중인 마지막 버전을 정한다. 거절에는 이유가 있어야 한다(400).
 * 심사자가 아니면 403, 없는 게시본 404, 심사할 버전이 없으면 409 다.
 */
const Body = Schema.Struct({ review: Schema.Literals(["approved", "rejected"]), reason: Schema.optionalKey(Schema.String) });

export const POST = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const parsed = Schema.decodeUnknownOption(Body)(await request.json().catch(() => undefined));

    if (parsed._tag === "None")
    {
        return Response.json({ error: "통과시키거나 거절해 주세요." }, { status: 400 });
    }

    const decided = await decideMarketListing((await params).id, { review: parsed.value.review, ...(parsed.value.reason === undefined ? {} : { reason: parsed.value.reason }) }, kernel);

    return decided.ok ? Response.json(ownMarketRow(decided.value)) : Response.json({ error: decided.reason }, { status: decided.status });
});
