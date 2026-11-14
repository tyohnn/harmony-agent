import { Option, Schema } from "effect";

import { inviteMember } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";

/**
 * 초대 만들기(12c). 소유자가 이메일로 초대하면 초대 링크를 돌려준다. 메일은 보내지 않는다.
 *
 * ⚠ 링크의 토큰은 이 답에만 실린다. DB 에는 해시만 남아 다시 보여 줄 수 없다.
 * ⚠ 링크의 앞은 요청이 온 주소다. 프록시 뒤에서 그 주소가 다르면 `OS_PUBLIC_URL` 을 쓴다.
 */
const Body = Schema.Struct({ email: Schema.String, role: Schema.optionalKey(Schema.Literals(["owner", "member"])) });

const STATUS = { "not-owner": 403, "invalid-email": 400, "already-invited": 409 } as const;

const originOf = (request: Request): string =>
{
    const configured = process.env.OS_PUBLIC_URL ?? "";

    return configured === "" ? new URL(request.url).origin : configured.replace(/\/$/, "");
};

export const POST = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "초대할 이메일을 적어 주세요." }, { status: 400 });
    }

    const invited = await inviteMember(kernel, body.value);

    return invited.kind === "refused"
        ? Response.json({ error: invited.error }, { status: STATUS[invited.reason] })
        : Response.json({ invitation: invited.invitation, link: `${originOf(request)}/invite/${encodeURIComponent(invited.token)}` }, { status: 201 });
});
