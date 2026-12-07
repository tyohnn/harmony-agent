import { withdrawListing } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";

/** 업로드한 조직의 소유자가 거둔다. 업로드한 조직의 줄이 아니면 404 다 */
export const DELETE = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const done = await withdrawListing((await params).id, kernel);

    return done.ok ? Response.json({ status: done.value.status }) : Response.json({ error: done.reason }, { status: done.status });
});
