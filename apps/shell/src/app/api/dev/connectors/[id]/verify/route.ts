import { verifyConnector } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";

/**
 * 커넥터의 도메인 소유 확인(7c). 커넥터 호스트의 `/.well-known/os-playground-challenge` 가 이 프로필의 토큰을 돌려주면 확인됨이다.
 * 남이 확인하지 않은 채 들고 있던 커넥터면 이 프로필로 가져온다.
 */
type Params = { params: Promise<{ id: string }> };

export const POST = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    const verified = await verifyConnector((await params).id, kernel);

    return verified.ok ? Response.json(verified.connector) : Response.json({ error: verified.reason }, { status: verified.status });
});
