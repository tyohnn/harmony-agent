import { interruptSession } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";
import { viewOnlyResponse } from "../../../_lib/viewOnly";

/** 실행되는 턴을 멈춘다. 실행되는 턴이 없으면 409, 다른 사람이 만든 프로젝트의 세션이면 403 · `reason: "view-only"`(2026-11-18) */
export const POST = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const stopped = await interruptSession((await params).id, kernel);

    if (stopped === "view-only")
    {
        return viewOnlyResponse("멈출");
    }

    return stopped ? new Response(null, { status: 204 }) : Response.json({ error: "실행 중인 턴이 없어요." }, { status: 409 });
});
