import { interruptSession } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/** 도는 차례를 멈춘다. 도는 차례가 없으면 409 */
export const POST = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    return await interruptSession((await params).id, kernel) ? new Response(null, { status: 204 }) : Response.json({ error: "실행 중인 턴이 없어요." }, { status: 409 });
});
