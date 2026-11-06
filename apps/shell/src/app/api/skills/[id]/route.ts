import { connection } from "next/server";
import { Option, Schema } from "effect";

import { addOrgSkillVersion, archiveOrgSkill, orgSkillDetail } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";
import { actorNames, named } from "../../_lib/people";
import { skillRow } from "../_lib/rows";

/**
 * 스킬 하나: 판의 목록, 새 판 올리기, 보관.
 *
 * ⚠ 판은 번호 차례이고 올린 이(사람 · 에이전트)의 이름을 싣는다. 새 판은 사람이 올리면 곧바로 서고 이 창구는 사람만 부른다.
 * ⚠ 에이전트가 올리는 제안은 이 창구로 오지 않는다. 사람이 정하는 것은 `versions/<번호>` 다.
 */
const Body = Schema.Struct({ content: Schema.String });

export const GET = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    await connection();

    const [detail, names] = await Promise.all([orgSkillDetail((await params).id, kernel), actorNames(kernel)]);

    if (detail === undefined)
    {
        return Response.json({ error: "스킬을 찾지 못했어요." }, { status: 404 });
    }

    return Response.json({
        ...skillRow(detail),
        createdBy: names.users[detail.skill.createdBy] ?? "사람",
        versions: detail.versions.map((version) => ({
            version: version.version,
            status: version.status,
            description: version.description,
            content: version.content,
            authoredBy: named(version.authoredBy, names),
            authoredAt: version.authoredAt,
            ...(version.decidedBy === undefined ? {} : { decidedBy: names.users[version.decidedBy] ?? "사람" }),
            ...(version.decidedAt === undefined ? {} : { decidedAt: version.decidedAt }),
        })),
    });
});

export const POST = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "SKILL.md 를 적어 주세요." }, { status: 400 });
    }

    const added = await addOrgSkillVersion((await params).id, body.value.content, kernel);

    return added.ok ? Response.json({ version: added.value.version, status: added.value.status }, { status: 201 }) : Response.json({ error: added.reason }, { status: added.status });
});

export const DELETE = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const archived = await archiveOrgSkill((await params).id, kernel);

    return archived.ok ? Response.json({ archived: true }) : Response.json({ error: archived.reason }, { status: archived.status });
});
