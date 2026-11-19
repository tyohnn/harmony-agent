import { connection } from "next/server";

import { deploymentRuns, getAgentInstance } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 배포된 에이전트의 실행 기록. 최근 것이 앞이다(Managed Agents 의 `GET /v1/deployment_runs?deployment_id=`). 실행마다 무엇이 실행했는지
 * (`schedule` · `webhook` · `manual`)와 연 세션의 번호나 오류가 있다.
 */
export const GET = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    await connection();

    const { id } = await params;

    if ((await getAgentInstance(id, kernel)) === undefined)
    {
        return Response.json({ error: "배포된 에이전트가 없어요." }, { status: 404 });
    }

    return Response.json(await deploymentRuns(id, kernel));
});
