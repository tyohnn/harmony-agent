import { Option, Schema } from "effect";

import { installOwnVersion } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";

/**
 * 개발자가 제 버전을 제 조직에 설치해 써 본다(7c-2, 게시 전). `granted` 는 동의한 권한이다.
 */
type Params = { params: Promise<{ id: string }> };

const Body = Schema.Struct({ granted: Schema.optionalKey(Schema.Array(Schema.String)) });

export const POST = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => ({})));
    const installed = await installOwnVersion((await params).id, Option.isSome(body) ? body.value.granted : undefined, kernel);

    return installed.ok ? Response.json({ appId: installed.appId }, { status: 201 }) : Response.json({ error: installed.reason }, { status: installed.status });
});
