import { isManagedDeployment, runDeployment } from "@os-playground/kernel";

import { MANAGED_DEPLOYMENT } from "@/lib/deployments";

import { asPerson } from "../../../_lib/kernel";
import { viewOnlyResponse } from "../../../_lib/viewOnly";

/**
 * 배포된 에이전트를 지금 실행한다(Console 의 「지금 실행」, Managed Agents 의 `POST /v1/deployments/:id/run`). 초기 메시지로 세션을 열고
 * 연 세션의 번호를 준다. 일시 중지한 배포된 에이전트도 지금 실행은 된다.
 *
 * ⚠ 하모니는 409 다(운영이 관리하고 배포된 에이전트로 보이지 않는다, 2026-11-19).
 * ⚠ 다른 사람이 만든 프로젝트를 맡은 배포된 에이전트의 턴은 그 사람의 연결로 돌아 403 `view-only` 다(2026-11-18).
 */
export const POST = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const { id } = await params;

    if (await isManagedDeployment(id, kernel))
    {
        return Response.json({ error: MANAGED_DEPLOYMENT }, { status: 409 });
    }

    const started = await runDeployment(id, kernel);

    if (started === "view-only")
    {
        return viewOnlyResponse("이 배포된 에이전트를 실행할");
    }

    return started === undefined ? Response.json({ error: "배포된 에이전트가 없거나 보관했거나 초기 메시지가 없어요." }, { status: 409 }) : Response.json(started, { status: 201 });
});
