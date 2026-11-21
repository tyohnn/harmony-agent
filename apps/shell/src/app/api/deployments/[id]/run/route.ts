import { getAgentInstance, runDeployment } from "@os-playground/kernel";

import { MANAGED_DEPLOYMENT } from "@/lib/deployments";

import { asPerson } from "../../../_lib/kernel";

/**
 * 고용한 에이전트를 지금 실행한다(Console 의 「지금 실행」, Managed Agents 의 `POST /v1/deployments/:id/run`). 초기 메시지로 세션을 열고
 * 연 세션의 번호를 준다. 일시 중지한 고용한 에이전트도 지금 실행은 된다.
 *
 * ⚠ 하모니는 409 다(운영이 관리하고 고용한 에이전트로 보이지 않는다, 2026-11-19).
 * ⚠ 남이 고용한 에이전트는 없는 것이라 404 다(고용한 에이전트는 고용한 사람의 것, 2026-11-20).
 */
export const POST = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const { id } = await params;

    const started = await runDeployment(id, kernel);

    if (started === "managed")
    {
        return Response.json({ error: MANAGED_DEPLOYMENT }, { status: 409 });
    }

    if (started === undefined && await getAgentInstance(id, kernel) === undefined)
    {
        return Response.json({ error: "고용한 에이전트가 없어요." }, { status: 404 });
    }

    return started === undefined ? Response.json({ error: "보관했거나 초기 메시지가 없어 실행할 수 없어요." }, { status: 409 }) : Response.json(started, { status: 201 });
});
