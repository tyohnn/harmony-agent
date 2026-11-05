import { connection } from "next/server";

import { deploymentRuns, getInstance } from "@os-playground/kernel";

/**
 * 배포의 실행 기록. 최근 것이 앞이다(Managed Agents 의 `GET /v1/deployment_runs?deployment_id=`). 실행마다 무엇이 깨웠는지
 * (`schedule` · `webhook` · `manual`)와 연 세션의 번호나 오류가 있다.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response>
{
    await connection();

    const { id } = await params;

    if ((await getInstance(id)) === undefined)
    {
        return Response.json({ error: "배포가 없어요." }, { status: 404 });
    }

    return Response.json(await deploymentRuns(id));
}
