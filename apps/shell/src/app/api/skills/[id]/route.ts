import { connection } from "next/server";

import { addOrgSkillVersion, archiveOrgSkill, orgSkillDetail } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";
import { actorNames, named } from "../../_lib/people";
import { skillRow } from "../_lib/rows";
import { readUpload } from "../_lib/upload";

/**
 * 스킬 하나: 버전의 목록(버전마다 폴더의 파일 목록), 새 버전 업로드(폴더 또는 `SKILL.md` 텍스트 하나), 보관.
 *
 * ⚠ 버전은 번호 차례이고 업로드한 이(사람 · 에이전트)의 이름을 담는다. 새 버전은 사람이 업로드하면 곧바로 서고 이 창구는 사람만 호출한다.
 * ⚠ 에이전트가 올리는 제안은 이 창구로 오지 않는다. 사람이 정하는 것은 `versions/<번호>` 다.
 */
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
            files: version.files,
            authoredBy: named(version.authoredBy, names),
            authoredAt: version.authoredAt,
            ...(version.decidedBy === undefined ? {} : { decidedBy: names.users[version.decidedBy] ?? "사람" }),
            ...(version.decidedAt === undefined ? {} : { decidedAt: version.decidedAt }),
            ...(version.review === undefined ? {} : { review: version.review }),
        })),
    });
});

export const POST = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const body = await readUpload(request, "SKILL.md 를 적어 주세요.");

    if (!body.ok)
    {
        return Response.json({ error: body.error }, { status: body.status ?? 400 });
    }

    const added = await addOrgSkillVersion((await params).id, body.upload, kernel);

    return added.ok ? Response.json({ version: added.value.version, status: added.value.status }, { status: 201 }) : Response.json({ error: added.reason }, { status: added.status });
});

export const DELETE = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const archived = await archiveOrgSkill((await params).id, kernel);

    return archived.ok ? Response.json({ archived: true }) : Response.json({ error: archived.reason }, { status: archived.status });
});
