import { Option, Schema } from "effect";

import { CONTEST_CHOICES } from "@os-playground/agents";
import { resolveContest } from "@os-playground/kernel";

import { callerOf, NO_SPACE, spaceOf, UNAVAILABLE } from "../../_lib/drive";
import { asPerson } from "../../_lib/kernel";

/**
 * 메모리 파일의 충돌 하나를 선택한다(`POST ?space=`, 2026-11-06). 본문은 `{ path, contest, choice, text? }` 이고, `choice` 는 새 내용으로 바꾸기(`new`) ·
 * 지금대로 두기(`old`) · 직접 고치기(`manual`, `text` 가 새 버전의 글)다.
 *
 * ⚠ 사람만 선택한다. 창의 사람의 자격으로 호출하고, 판정은 커널(`resolveContest`)이 한다. 읽지 못하는 파일이나 없는 충돌은 404, 읽기만 하면 403 이다.
 */
const Body = Schema.Struct({ path: Schema.String, contest: Schema.String, choice: Schema.Literals(CONTEST_CHOICES), text: Schema.optionalKey(Schema.String) });

export const POST = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    const space = spaceOf(request);
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (space === undefined)
    {
        return NO_SPACE();
    }

    if (Option.isNone(body))
    {
        return Response.json({ error: "선택하지 못했어요. 다시 해 주세요." }, { status: 400 });
    }

    const resolved = await resolveContest(space, body.value.path, body.value.contest, body.value.choice, body.value.text, callerOf(kernel), kernel);

    switch (resolved.kind)
    {
        case "resolved":
            return Response.json({ kind: "resolved", version: resolved.version });
        case "missing":
            return Response.json({ error: "이미 선택한 충돌이에요. 메모리를 다시 열어 주세요." }, { status: 404 });
        case "denied":
            return Response.json({ error: "이 공간은 읽기만 할 수 있어요." }, { status: 403 });
        case "invalid":
            return Response.json({ error: "고친 내용 맨 앞에 이름과 설명을 달아 주세요." }, { status: 400 });
        case "conflict":
            return Response.json({ error: "그사이 다른 곳에서 고쳤어요. 새로 불러와 다시 선택해 주세요." }, { status: 409 });
        case "unavailable":
            return UNAVAILABLE();
    }
});
