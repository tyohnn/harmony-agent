import { Option, Schema } from "effect";

import { hookSecret } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 배포의 웹훅 비밀을 보이거나 새로 만든다. 없으면 이때 만든다. `rotate` 를 주면 새로 만들어 앞의 것을 덮는다.
 *
 * ⚠ POST 로만 준다. 비밀이 미리 읽기나 캐시에 남지 않게 하려는 것이다.
 * ⚠ 로그인이 없는 동안에는 이 창을 여는 사람이면 누구나 읽는다. 로그인이 들어오면 배포를 고칠 수 있는 사람만 읽게 한다.
 */
const Body = Schema.Struct({ rotate: Schema.optionalKey(Schema.Boolean) });

export const POST = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => ({})));
    const secret = await hookSecret((await params).id, { rotate: Option.isSome(body) && body.value.rotate === true }, kernel);

    return secret === undefined
        ? Response.json({ error: "배포가 없어요." }, { status: 404 })
        : Response.json({ secret }, { headers: { "cache-control": "no-store" } });
});
