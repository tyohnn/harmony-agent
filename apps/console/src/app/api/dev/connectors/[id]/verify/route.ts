import { Option, Schema } from "effect";

import { verifyConnector } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";

/**
 * 커넥터의 도메인 소유 확인(7c). 도전 주소(`base`, 비우면 MCP 서버의 origin)의 `/.well-known/os-playground-challenge` 가 이 프로필의 토큰을
 * 돌려주면 확인됨이다. 도전 주소는 MCP 호스트나 그 상위 호스트의 https origin 이어야 하고, 아니면 422 다. 남이 확인하지 않은 채 들고 있던
 * 커넥터면 이 프로필로 가져온다.
 */
type Params = { params: Promise<{ id: string }> };

const Body = Schema.Struct({ base: Schema.optionalKey(Schema.String) });

export const POST = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => ({})));
    const verified = await verifyConnector((await params).id, Option.isSome(body) && body.value.base !== undefined ? { base: body.value.base } : {}, kernel);

    return verified.ok ? Response.json(verified.connector) : Response.json({ error: verified.reason }, { status: verified.status });
});
