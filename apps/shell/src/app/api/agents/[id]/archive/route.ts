import { archiveAgent } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 에이전트(정의)를 보관한다. 보관한 에이전트는 읽기만 하고 새 배포 · 새 세션을 받지 않는다. 이미 보관했으면 그대로 돌려준다.
 */
type Params = { params: Promise<{ id: string }> };

export const POST = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    const archived = await archiveAgent((await params).id, kernel);

    return archived === undefined ? Response.json({ error: "정의가 없어요." }, { status: 404 }) : Response.json(archived);
});
