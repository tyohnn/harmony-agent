import { connection } from "next/server";

import { canControlProject, canCoordinate, sameActor, type Actor } from "@os-playground/agents";
import { getProject, listTeams } from "@os-playground/kernel";

import { actorNames, named } from "../../../_lib/people";
import { asPerson } from "../../../_lib/kernel";

/**
 * 프로젝트에 누가 함께하는가. 함께하는 팀(연 팀이 맨 앞) · 코디네이터 · 따로 초대한 이 · 함께하는 사람과 배포된 에이전트 모두(`members`)와,
 * 코디네이터로 선택할 수 있는 배포된 에이전트(`candidates`)를 준다.
 *
 * ⚠ 코디네이터로 선택할 수 있는 이는 함께하는 팀의 에이전트와 초대한 에이전트다(`@os-playground/agents` 의 `canCoordinate`). 사람은 선택하지
 *    못하고, 팀 밖의 에이전트를 맡기려면 먼저 초대한다.
 * ⚠ 코디네이터를 바꿀 수 있는지(`editable`)는 프로젝트를 만든 사람인지다(2026-11-18, `canControlProject`). 창구(`PUT …/coordinator`)도 같은 규칙으로 막는다.
 */
export const GET = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    await connection();

    const project = await getProject((await params).id, kernel);

    if (project === undefined)
    {
        return Response.json({ error: "프로젝트가 없어요." }, { status: 404 });
    }

    const [teams, names] = await Promise.all([listTeams(kernel), actorNames(kernel)]);
    const joined = project.teamIds.flatMap((teamId) => teams.filter((team) => team.id === teamId));
    const members = [...joined.flatMap((team) => team.members), ...project.invitees]
        .reduce<ReadonlyArray<Actor>>((picked, actor) => (picked.some((seen) => sameActor(seen, actor)) ? picked : [...picked, actor]), []);

    return Response.json({
        teams: joined.map((team) => ({ id: team.id, name: team.name, origin: team.id === project.originTeamId })),
        coordinator: named(project.coordinator, names),
        invitees: project.invitees.map((invitee) => named(invitee, names)),
        members: members.map((actor) => named(actor, names)),
        candidates: members.filter((actor) => canCoordinate(project, teams, actor)).map((actor) => named(actor, names)),
        editable: canControlProject(project, kernel.principal),
    });
});
