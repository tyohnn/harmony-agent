import { Option, Schema } from "effect";

import { createBrowserLink, listBrowserLinks } from "@os-playground/kernel";

import { asSignedIn } from "../_lib/kernel";

/**
 * 사람의 브라우저를 잇는 열쇠(2026-11-09). 목록과 만들기.
 *
 * ⚠ 열쇠는 사람의 것이고 조직에 묶이지 않아 세션만 본다(`asSignedIn`).
 * ⚠ 열쇠의 원문은 만든 답에만 싣는다. 목록에는 이름 · 때만 있다.
 */
const Body = Schema.Struct({ label: Schema.String });

export const GET = asSignedIn(async (_request, _context: unknown, { env, person }): Promise<Response> =>
    Response.json({ links: await listBrowserLinks(person.userId, env.store) }, { headers: { "Cache-Control": "private, no-store" } }));

export const POST = asSignedIn(async (request, _context: unknown, { env, person }): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "이 브라우저의 이름을 적어 주세요." }, { status: 400 });
    }

    const created = await createBrowserLink(person.userId, body.value.label, env.store);

    return created.kind === "invalid"
        ? Response.json({ error: created.reason }, { status: 400 })
        : Response.json({ link: created.link, token: created.token }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
});
