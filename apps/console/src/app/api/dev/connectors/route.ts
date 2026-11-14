import { connection } from "next/server";

import { myConnectors, registerConnector } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";

/**
 * 호출한 사람이 등록한 커넥터들과 도전 토큰(`GET`), 커넥터 등록하기(`POST`, 7c-1). 등록하면 바로 한 번 스캔한다.
 *
 * ⚠ 같은 주소를 다른 개발자가 확인하지 않은 채 들고 있으면 409 와 `claimable`(그 커넥터의 번호)을 준다. 도메인을 확인하면 가져온다.
 */
export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    return Response.json(await myConnectors(kernel));
});

export const POST = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    const registered = await registerConnector(await request.json().catch(() => null), kernel);

    return registered.ok
        ? Response.json(registered, { status: 201 })
        : Response.json({ error: registered.reason, ...(registered.claimable === undefined ? {} : { claimable: registered.claimable }) }, { status: registered.status });
});
