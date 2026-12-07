import { connection } from "next/server";

import { canControlProject } from "@os-playground/agents";
import { getProject } from "@os-playground/kernel";

import { actorNames, named } from "../../../_lib/people";
import { asPerson } from "../../../_lib/kernel";

/**
 * 프로젝트에 누가 함께하는가. 코디네이터(늘 하모니) · 따로 더한 이 · 함께하는 사람과 고용한 에이전트 모두(`members`)를 준다.
 * 팀은 2026-11-20 에 걷었다. 프로젝트는 팀 없이만 열리고 에이전트는 프로젝트에 바로 더한다.
 *
 * ⚠ 에이전트를 더하고 뺄 수 있는지(`editable`)는 프로젝트를 만든 사람인지다(2026-11-18, `canControlProject`).
 */
export const GET = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    await connection();

    const project = await getProject((await params).id, kernel);

    if (project === undefined)
    {
        return Response.json({ error: "프로젝트가 없어요." }, { status: 404 });
    }

    const names = await actorNames(kernel);

    return Response.json({
        coordinator: named(project.coordinator, names),
        invitees: project.invitees.map((invitee) => named(invitee, names)),
        members: project.invitees.map((invitee) => named(invitee, names)),
        editable: canControlProject(project, kernel.principal),
    });
});
