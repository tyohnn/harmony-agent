import { connection } from "next/server";

import { createOrgSkill, listOrgSkills } from "@os-playground/kernel";

import { asPerson } from "../_lib/kernel";
import { skillRow } from "./_lib/rows";
import { readUpload } from "./_lib/upload";

/**
 * 독립 스킬(2026-11-06). 목록은 지금 버전과 기다리는 제안의 수를 주고, 만들기는 폴더(또는 `SKILL.md` 글 하나)를 받아 첫 버전을 곧바로 세운다.
 *
 * ⚠ 보관한 스킬은 `?archived=1` 일 때만 싣는다. 만들기는 사람만 한다.
 * ⚠ 만들기의 `appId` 는 스킬이 들 조직 앱이다(2026-11-16). 조직 앱이 아니면 404, 보관한 앱이면 403 이고, 비우면 스킬 이름으로 조직 앱을 새로 세운다.
 */
export const GET = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    const archived = new URL(request.url).searchParams.get("archived") === "1";

    return Response.json((await listOrgSkills(kernel, { archived })).map(skillRow));
});

export const POST = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    const body = await readUpload(request, "스킬 이름과 SKILL.md 를 적어 주세요.");

    if (!body.ok || body.name === undefined)
    {
        return Response.json({ error: body.ok ? "스킬 이름을 적어 주세요." : body.error }, { status: body.ok ? 400 : body.status ?? 400 });
    }

    const made = await createOrgSkill(body.name.trim(), body.upload, kernel, new Date(), body.appId);

    return made.ok ? Response.json(skillRow(made.value), { status: 201 }) : Response.json({ error: made.reason }, { status: made.status });
});
