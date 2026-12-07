import { connection } from "next/server";

import { archiveOrgApp, listOrgSkills, orgAppRow } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";
import { skillRow } from "../../skills/_lib/rows";
import { orgAppJson } from "../_lib/rows";

type Params = { params: Promise<{ id: string }> };

/**
 * 조직 앱 하나(2026-11-16). 읽기는 앱과 든 스킬의 줄(스킬 목록과 같은 모양)을 싣고, 보관한 앱도 읽힌다. 조직 앱이 아니거나 없으면 404 다.
 * 삭제는 보관이다. 안의 스킬도 보관되고, 만든 사람과 조직 소유자만 한다(403).
 */
export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const id = (await params).id;
    const [row, skills] = await Promise.all([orgAppRow(id, kernel), listOrgSkills(kernel)]);

    if (row === undefined)
    {
        return Response.json({ error: "앱을 찾지 못했어요." }, { status: 404 });
    }

    const mine = skills.filter((summary) => summary.skill.appId === id);

    return Response.json({ ...orgAppJson(row, mine.length), skillRows: mine.map(skillRow) });
});

export const DELETE = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    const archived = await archiveOrgApp((await params).id, kernel);

    return archived.ok ? Response.json({ archived: true }) : Response.json({ error: archived.reason }, { status: archived.status });
});
