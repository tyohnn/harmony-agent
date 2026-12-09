import { connection } from "next/server";
import { Option, Schema } from "effect";

import { createOrgApp, listOrgApps, listOrgSkills, orgAppRow } from "@os-playground/kernel";

import { asPerson } from "../_lib/kernel";
import { orgAppJson } from "./_lib/rows";

/**
 * 조직 앱(2026-11-16). 목록은 커넥터 없는 앱까지 싣고(`GET /api/apps` 는 서버가 선 앱만 싣는다), 줄마다 든 스킬의 수와 보는 사람이 할 수 있는 일을 싣는다.
 * 만들기는 이름 하나를 받고 구성원 누구나 한다. 이름이 틀리면 400, 사람 없이 들어온 길은 403 이다.
 */
const Create = Schema.Struct({ name: Schema.String });

const countByApp = (skills: ReadonlyArray<{ readonly skill: { readonly appId: string } }>): ReadonlyMap<string, number> =>
{
    const counts = new Map<string, number>();

    for (const { skill } of skills)
    {
        counts.set(skill.appId, (counts.get(skill.appId) ?? 0) + 1);
    }

    return counts;
};

export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    const [apps, skills] = await Promise.all([listOrgApps(kernel), listOrgSkills(kernel)]);
    const counts = countByApp(skills);

    return Response.json(apps.map((row) => orgAppJson(row, counts.get(row.app.id) ?? 0)));
});

export const POST = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Create)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "앱 이름을 적어 주세요." }, { status: 400 });
    }

    const made = await createOrgApp(body.value.name, kernel);

    if (!made.ok)
    {
        return Response.json({ error: made.reason }, { status: made.status });
    }

    const row = await orgAppRow(made.value.id, kernel);

    return row === undefined ? Response.json({ error: "앱을 찾지 못했어요." }, { status: 404 }) : Response.json(orgAppJson(row, 0), { status: 201 });
});
