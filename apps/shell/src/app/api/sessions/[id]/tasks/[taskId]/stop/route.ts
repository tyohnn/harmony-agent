import { stopTask } from "@os-playground/kernel";

import { asPerson } from "../../../../../_lib/kernel";
import { viewOnlyResponse } from "../../../../../_lib/viewOnly";

/** 백그라운드 작업 하나를 멈춘다. 실행되는 턴이 없거나 그 작업을 모르면 404, 다른 사람이 만든 프로젝트의 세션이면 403 · `reason: "view-only"`(2026-11-18) */
export const POST = asPerson(async (_request, { params }: { params: Promise<{ id: string; taskId: string }> }, kernel): Promise<Response> =>
{
    const { id, taskId } = await params;
    const stopped = await stopTask(id, taskId, kernel);

    if (stopped === "view-only")
    {
        return viewOnlyResponse("작업을 멈출");
    }

    return stopped ? new Response(null, { status: 204 }) : Response.json({ error: "이미 끝난 작업이에요." }, { status: 404 });
});
