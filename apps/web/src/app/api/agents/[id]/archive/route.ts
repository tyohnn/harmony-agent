import { archiveAgent } from "@os-playground/kernel";

import { MANAGED_DEPLOYMENT } from "@/lib/deployments";

import { asPerson } from "../../../_lib/kernel";

/**
 * 에이전트 정의를 보관한다. 보관한 에이전트는 읽기만 하고 새로 고용하지 못하고 새 세션을 받지 않는다. 이미 보관했으면 그대로 돌려준다.
 * 하모니의 에이전트 정의는 보관하지 못해 409 다(2026-11-08). 남의 정의는 없는 정의라 404 다(정의는 만든 사람의 것, 2026-11-20).
 */
type Params = { params: Promise<{ id: string }> };

export const POST = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    const archived = await archiveAgent((await params).id, kernel);

    if (archived === "managed")
    {
        return Response.json({ error: MANAGED_DEPLOYMENT }, { status: 409 });
    }

    return archived === undefined ? Response.json({ error: "에이전트 정의가 없어요." }, { status: 404 }) : Response.json(archived);
});
