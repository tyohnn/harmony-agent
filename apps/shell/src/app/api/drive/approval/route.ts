import { Option, Schema } from "effect";

import { resolveApproval } from "@os-playground/kernel";

import { callerOf, NO_SPACE, spaceOf } from "../../_lib/drive";
import { asPerson } from "../../_lib/kernel";

/**
 * 에이전트 공간에 쓰려던 정리의 제안 하나를 받아들이거나 거절한다(`POST ?space=`, 2026-11-06). 본문은 `{ path, choice }` 이고 `path` 는 제안 파일
 * (`memory/.proposed/…`), `choice` 는 `approve` · `reject` 다.
 *
 * ⚠ 사람만 고른다. 창의 사람의 자격으로 부르고, 판정은 커널(`resolveApproval`)이 한다. 없는 제안이나 이미 고른 제안은 404, 조직 소유자가 아니면 403 이다.
 */
const Body = Schema.Struct({ path: Schema.String, choice: Schema.Literals(["approve", "reject"]) });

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
        return Response.json({ error: "고르지 못했어요. 다시 해 주세요." }, { status: 400 });
    }

    const resolved = await resolveApproval(space, body.value.path, body.value.choice, callerOf(kernel), kernel);

    switch (resolved.kind)
    {
        case "resolved":
            return Response.json({ kind: "resolved", written: resolved.written });
        case "missing":
            return Response.json({ error: "이 제안을 찾지 못했어요. 이미 고른 제안일 수 있어요. 파일 목록을 다시 열어 확인해 주세요." }, { status: 404 });
        case "denied":
            return Response.json({ error: "조직 소유자만 에이전트의 메모리를 받아들이거나 거절할 수 있어요." }, { status: 403 });
        case "invalid":
            return Response.json({ error: "제안한 내용이 메모리 파일의 규칙에 맞지 않아요. 거절해 주세요." }, { status: 400 });
        case "conflict":
            return Response.json({ error: "제안한 뒤에 그 파일이 바뀌었어요. 거절해 주세요. 새 대화가 쌓이면 다시 제안돼요." }, { status: 409 });
    }
});
