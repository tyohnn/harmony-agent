import { Option, Schema } from "effect";

import { approveSubmission, publishSubmission, rejectSubmission, startReview, withdrawSubmission } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 제출의 상태 옮기기(7c-3 · 7c-4). `withdraw`(개발자) · `start`(심사 시작) · `approve` · `reject`(까닭 `note` 가 있어야 한다) · `publish`(개발자).
 *
 * ⚠ 누가 할 수 있는지는 커널이 판정한다. 심사자가 아니면 403, 지금 상태에서 할 수 없으면 409 다.
 */
type Params = { params: Promise<{ id: string; action: string }> };

const Body = Schema.Struct({ note: Schema.optionalKey(Schema.String) });

export const POST = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const { id, action } = await params;
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => ({})));
    const note = Option.isSome(body) ? body.value.note : undefined;

    if (action === "publish")
    {
        const published = await publishSubmission(id, kernel);

        return published.ok ? Response.json({ listing: published.listing, followed: published.followed, asked: published.asked }) : Response.json({ error: published.reason }, { status: published.status });
    }

    const decided = action === "withdraw"
        ? await withdrawSubmission(id, kernel)
        : action === "start"
            ? await startReview(id, kernel)
            : action === "approve"
                ? await approveSubmission(id, note, kernel)
                : action === "reject"
                    ? await rejectSubmission(id, note ?? "", kernel)
                    : undefined;

    if (decided === undefined)
    {
        return Response.json({ error: "모르는 동작이에요." }, { status: 404 });
    }

    if (!decided.ok)
    {
        return Response.json({ error: decided.reason }, { status: decided.status });
    }

    const { sealedAccount: _sealed, ...visible } = decided.submission;

    return Response.json(visible);
});
