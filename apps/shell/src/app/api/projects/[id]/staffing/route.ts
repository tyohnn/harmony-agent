import { connection } from "next/server";

import { sameActor, type Actor } from "@os-playground/agents";
import { getProject, listTeams } from "@os-playground/kernel";

import { actorNames, named } from "../../../_lib/people";
import { asPerson } from "../../../_lib/kernel";

/**
 * 프로젝트에 누가 함께하는가. 함께하는 팀(연 팀이 맨 앞) · 진행 담당 · 따로 초대한 이와, 진행 담당으로 고를 수 있는 이를 준다.
 *
 * ⚠ 진행 담당으로 고를 수 있는 이는 함께하는 팀의 팀원과 초대한 이다(`@os-playground/agents` 의 `canCoordinate`). 그 밖의 이를
 *    맡기려면 먼저 초대한다.
 * ⚠ 팀이 없는 옛 프로젝트는 팀이 빈 목록이다. 초대한 이와 진행 담당만 함께한다.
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
    const candidates = [...joined.flatMap((team) => team.members), ...project.invitees]
        .reduce<ReadonlyArray<Actor>>((picked, actor) => (picked.some((seen) => sameActor(seen, actor)) ? picked : [...picked, actor]), []);

    return Response.json({
        teams: joined.map((team) => ({ id: team.id, name: team.name, origin: team.id === project.originTeamId })),
        coordinator: project.coordinator === undefined ? null : named(project.coordinator, names),
        invitees: project.invitees.map((invitee) => named(invitee, names)),
        candidates: candidates.map((actor) => named(actor, names)),
    });
});
