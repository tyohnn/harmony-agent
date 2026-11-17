import { Option, Schema } from "effect";

import { chooseTenant, jarOf, kernelEnv } from "@os-playground/kernel";

import { NO_SESSION, withCookies } from "../../_lib/kernel";

/**
 * 조직을 바꾼다. 구성원인 조직이면 조직 쿠키를 담고, 구성원이 아닌 조직이면 403 으로 거절한다.
 *
 * ⚠ 쿠키는 선택할 뿐이다. 다음 요청마다 관문이 소속과 다시 비교한다.
 */
const Body = Schema.Struct({ tenantId: Schema.String });

export async function PUT(request: Request): Promise<Response>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "바꿀 조직을 선택해 주세요." }, { status: 400 });
    }

    const chosen = await chooseTenant(jarOf(request.headers.get("cookie")), body.value.tenantId, kernelEnv(), new Date());

    switch (chosen.kind)
    {
        case "no-session":
            return Response.json(NO_SESSION, { status: 401 });
        case "not-member":
            return Response.json({ error: "그 조직의 멤버가 아니에요." }, { status: 403 });
        case "switched":
            return withCookies({ id: chosen.tenantId }, [chosen.cookie]);
    }
}
