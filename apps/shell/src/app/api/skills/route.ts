import { connection } from "next/server";
import { Option, Schema } from "effect";

import { createOrgSkill, listOrgSkills } from "@os-playground/kernel";

import { asPerson } from "../_lib/kernel";
import { skillRow } from "./_lib/rows";

/**
 * 독립 스킬(2026-11-06). 목록은 지금 판과 기다리는 제안의 수를 주고, 만들기는 `SKILL.md` 글을 받아 첫 판을 곧바로 세운다.
 *
 * ⚠ 보관한 스킬은 `?archived=1` 일 때만 싣는다. 만들기는 사람만 한다.
 */
const Body = Schema.Struct({ name: Schema.String, content: Schema.String });

export const GET = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    const archived = new URL(request.url).searchParams.get("archived") === "1";

    return Response.json((await listOrgSkills(kernel, { archived })).map(skillRow));
});

export const POST = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "스킬 이름과 SKILL.md 를 적어 주세요." }, { status: 400 });
    }

    const made = await createOrgSkill(body.value.name.trim(), body.value.content, kernel);

    return made.ok ? Response.json(skillRow(made.value), { status: 201 }) : Response.json({ error: made.reason }, { status: made.status });
});
