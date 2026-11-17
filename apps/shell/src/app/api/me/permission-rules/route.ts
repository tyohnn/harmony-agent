import { Option, Schema } from "effect";

import { myPermissionRules, revokeMyPermissionRule } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";

/**
 * 들어온 사람의 「항상 허용」 규칙(2026-11-11, 계정 메뉴의 「항상 허용한 것」). 읽기(`GET`)와 하나 거두기(`DELETE`).
 *
 * ⚠ 사람 번호는 항상 세션(관문이 세운 설정)에서 온다. 본문은 자리 · 도구 이름 · 규칙 텍스트만 받아 남의 줄을 가리킬 방법이 없다.
 *    그 사람의 줄에 없으면(남의 규칙 · 없는 규칙) 404 다.
 */
const Target = Schema.Struct({
    seat: Schema.String.check(Schema.isMinLength(1)),
    toolName: Schema.String.check(Schema.isMinLength(1)),
    ruleContent: Schema.optionalKey(Schema.String),
});

export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> => Response.json(await myPermissionRules(kernel)));

export const DELETE = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    const target = Schema.decodeUnknownOption(Target)(await request.json().catch(() => null));

    if (Option.isNone(target))
    {
        return Response.json({ error: "철회할 규칙을 선택해 주세요." }, { status: 400 });
    }

    return (await revokeMyPermissionRule(kernel, target.value)) === "revoked"
        ? Response.json({ ok: true })
        : Response.json({ error: "그 규칙을 찾지 못했어요." }, { status: 404 });
});
