import { Option, Schema } from "effect";

import { verifyConnector } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";

/**
 * 커넥터의 도메인 소유 확인(7c). 도전 주소(`base`, 비우면 MCP 서버의 origin)의 `/.well-known/os-playground-challenge` 가 이 프로필의 토큰을
 * 돌려주면 확인됨이다. 도전 주소는 MCP 호스트나 그 상위 호스트의 https origin 이어야 하고, 아니거나 본문을 읽지 못하면 422 다. 남이 확인하지 않은 채 들고 있던
 * 커넥터면 이 프로필로 가져온다.
 */
type Params = { params: Promise<{ id: string }> };

const Body = Schema.Struct({ base: Schema.optionalKey(Schema.String) });

export const POST = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    // 본문이 없으면 서버 주소로 확인한다. 읽지 못하는 본문은 저장한 도전 주소를 삭제하지 않게 422 로 거절한다
    const raw = await request.text();
    const body = raw.trim() === "" ? Option.some<typeof Body.Type>({}) : Schema.decodeUnknownOption(Schema.fromJsonString(Body))(raw);

    if (Option.isNone(body))
    {
        return Response.json({ error: "보낸 값을 읽지 못했어요. 다시 해 주세요." }, { status: 422 });
    }

    const verified = await verifyConnector((await params).id, body.value.base === undefined ? {} : { base: body.value.base }, kernel);

    return verified.ok ? Response.json(verified.connector) : Response.json({ error: verified.reason }, { status: verified.status });
});
