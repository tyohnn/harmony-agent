import { Option, Schema } from "effect";

import { createOrganization, orgCookie } from "@os-playground/kernel";

import { asSignedIn, withCookies } from "../_lib/kernel";

/**
 * 조직 만들기(12c). 로그인한 사람이 새 조직을 세우면 그 사람이 소유자이고 기본 환경이 함께 선다. 조직 쿠키를 실어 만든 조직으로 옮긴다.
 *
 * ⚠ 아직 어느 조직의 구성원도 아닌 사람도 만들 수 있게 세션만 본다(`asSignedIn`).
 */
const Body = Schema.Struct({ name: Schema.String });

export const POST = asSignedIn(async (request, _context: unknown, { env, person }): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "조직 이름을 적어 주세요." }, { status: 400 });
    }

    const created = await createOrganization(env, person, body.value.name);

    return created.kind === "invalid"
        ? Response.json({ error: created.error }, { status: 400 })
        : withCookies({ id: created.tenant.id, name: created.tenant.name }, [orgCookie(created.tenant.id)], 201);
});
