import { runDeployment } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 배포된 에이전트를 지금 실행한다(Console 의 「지금 실행」, Managed Agents 의 `POST /v1/deployments/:id/run`). 초기 메시지로 세션을 열고
 * 연 세션의 번호를 준다. 일시 중지한 배포된 에이전트도 지금 실행은 된다.
 */
export const POST = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const started = await runDeployment((await params).id, kernel);

    return started === undefined ? Response.json({ error: "배포된 에이전트가 없거나 보관했거나 초기 메시지가 없어요." }, { status: 409 }) : Response.json(started, { status: 201 });
});
