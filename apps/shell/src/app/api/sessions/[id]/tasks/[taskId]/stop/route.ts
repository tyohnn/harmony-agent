import { stopTask } from "@os-playground/kernel";

import { asPerson } from "../../../../../_lib/kernel";

/** 백그라운드 작업 하나를 멈춘다. 실행되는 턴이 없거나 그 작업을 모르면 404 */
export const POST = asPerson(async (_request, { params }: { params: Promise<{ id: string; taskId: string }> }, kernel): Promise<Response> =>
{
    const { id, taskId } = await params;

    return await stopTask(id, taskId, kernel) ? new Response(null, { status: 204 }) : Response.json({ error: "멈출 작업이 없어요." }, { status: 404 });
});
