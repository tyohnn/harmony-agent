import { archiveEnvironment } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 환경을 보관한다(Managed Agents 의 `POST /v1/environments/{id}/archive`). 보관한 환경은 읽기만 하고 새 배포된 에이전트가 선택하지 못하며, 이미 가리키는
 * 배포된 에이전트와 세션은 그대로 간다. 다시 보관해도 처음 보관한 때를 둔다.
 *
 * ⚠ 기본 환경은 배포된 에이전트 없는 세션이 늘 가리키므로 보관하지 못해 409 다.
 */
export const POST = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const archived = await archiveEnvironment((await params).id, kernel);

    if (archived === undefined)
    {
        return Response.json({ error: "환경이 없어요." }, { status: 404 });
    }

    return archived === "default" ? Response.json({ error: "기본 환경은 보관할 수 없어요." }, { status: 409 }) : Response.json(archived);
});
