import { connection } from "next/server";
import { Option, Schema } from "effect";

import { installConnector, storeConnector } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 커넥터 하나(`GET`)와 이 조직에 스킬 없는 앱으로 설치하기(`POST`, 7c-1).
 *
 * ⚠ 설치의 `values` 는 주소 프레임의 변수다. 커널이 프레임의 origin 을 벗어나지 않게 채운다. `granted` 는 동의한 권한이고 청하지 않은 이름은 버린다.
 * ⚠ `label` 을 주면 같은 커넥터의 연결을 하나 더 세운다(다른 계정). 앱 번호는 커널이 짓고 응답의 `appId` 로 돌려준다.
 * ⚠ 남의 개발자 커넥터는 없는 것으로 답한다(404).
 */
type Params = { params: Promise<{ slug: string }> };

const Body = Schema.Struct({
    values: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
    granted: Schema.optionalKey(Schema.Array(Schema.String)),
    label: Schema.optionalKey(Schema.String),
});

export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const row = await storeConnector((await params).slug, kernel);

    return row === undefined ? Response.json({ error: "커넥터를 찾지 못했어요." }, { status: 404 }) : Response.json(row);
});

export const POST = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => ({})));
    const installed = await installConnector((await params).slug, Option.isSome(body) ? body.value : {}, kernel);

    return installed.ok ? Response.json({ appId: installed.appId }, { status: 201 }) : Response.json({ error: installed.reason }, { status: installed.status });
});
