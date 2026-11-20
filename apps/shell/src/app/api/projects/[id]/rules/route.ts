import { connection } from "next/server";
import { Option, Schema } from "effect";

import { RULE_LINE_LIMITS } from "@os-playground/agents";
import { projectRules, setProjectRules } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";
import { viewOnlyResponse } from "../../../_lib/viewOnly";

/**
 * 프로젝트의 규칙(2026-11-18). 프로젝트 설정이 읽고 통째로 바꾼다. 읽기는 호출한 사람이 고칠 수 있는지(`editable`)를 함께 준다.
 * 규칙은 시스템 프롬프트의 「## 규칙」에 에이전트의 규칙과 함께 실린다(커널의 `project-rules.ts`).
 *
 * ⚠ 없거나 볼 수 없는 프로젝트는 404, 고칠 수 없는 사람은 403 · `reason: "view-only"`(만든 사람만 다룬다), 줄 수 · 줄 길이의 상한을 넘으면 400 이다.
 */
type Params = { params: Promise<{ id: string }> };

const Body = Schema.Struct({ rules: Schema.Array(Schema.String) });

const MISSING = { error: "프로젝트가 없어요." };

export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const view = await projectRules((await params).id, kernel);

    return view === undefined ? Response.json(MISSING, { status: 404 }) : Response.json(view);
});

export const PUT = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "규칙을 글 목록으로 보내 주세요." }, { status: 400 });
    }

    const changed = await setProjectRules((await params).id, body.value.rules, kernel);

    switch (changed.kind)
    {
        case "saved":
            return Response.json({ rules: changed.rules, editable: true });
        case "missing":
            return Response.json(MISSING, { status: 404 });
        case "view-only":
            return viewOnlyResponse("규칙을 고칠");
        case "invalid":
            return Response.json({ error: changed.issue === "too_many_rules" ? `규칙은 ${RULE_LINE_LIMITS.count}줄까지 적을 수 있어요.` : `규칙 한 줄은 ${RULE_LINE_LIMITS.length}자까지예요.` }, { status: 400 });
    }
});
