import { Option, Schema } from "effect";

import { ACCOUNT_NAME_LIMIT, createOrganization, orgCookie } from "@os-playground/kernel";

import { asSignedIn, withCookies } from "../_lib/kernel";

/**
 * 조직 만들기(12c). 로그인한 사람이 새 조직을 세우면 그 사람이 소유자이고 기본 환경이 함께 선다. 조직 쿠키를 실어 만든 조직으로 옮긴다.
 *
 * ⚠ 아직 어느 조직의 구성원도 아닌 사람도 만들 수 있게 세션만 본다(`asSignedIn`).
 * ⚠ 온보딩(`/welcome`)은 그 사람의 이름(`ownerName`)을 함께 보낸다. 이름은 이 조직의 구성원 줄에 남고, 레일 · 구성원 목록이 그 이름으로 부른다.
 *    비우면 세션의 이름(로컬 계정의 이름, Supabase 면 이메일의 앞부분)이다.
 */
const Body = Schema.Struct({ name: Schema.String, ownerName: Schema.optional(Schema.String) });

export const POST = asSignedIn(async (request, _context: unknown, { env, person }): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "조직 이름을 적어 주세요." }, { status: 400 });
    }

    const ownerName = (body.value.ownerName ?? "").trim();

    if (body.value.ownerName !== undefined && (ownerName === "" || ownerName.length > ACCOUNT_NAME_LIMIT))
    {
        return Response.json({ error: `이름은 1자에서 ${ACCOUNT_NAME_LIMIT}자까지 적어 주세요.` }, { status: 400 });
    }

    const created = await createOrganization(env, ownerName === "" ? person : { ...person, name: ownerName }, body.value.name);

    return created.kind === "invalid"
        ? Response.json({ error: created.error }, { status: 400 })
        : withCookies({ id: created.tenant.id, name: created.tenant.name }, [orgCookie(created.tenant.id)], 201);
});
