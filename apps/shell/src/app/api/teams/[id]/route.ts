import { connection } from "next/server";

import { isEveryoneTeam, teamRemoval } from "@os-playground/agents";
import { getTeam, listProjects, personOf } from "@os-playground/kernel";

import { actorNames, leadName, named } from "../../_lib/people";
import { asPerson } from "../../_lib/kernel";

/**
 * 팀 하나. 팀원(사람과 배포)의 이름 · 팀 코디네이터 · 이 팀이 함께하는 프로젝트를 함께 준다.
 *
 * ⚠ 팀원은 들어온 차례이고, 팀 코디네이터는 팀원 가운데 하나다. 프로젝트는 이 팀이 연 것만이 아니라 함께하는 것을 모두 준다.
 * ⚠ 「전체」 팀이면 `everyone` 이 참이다. 팀원마다 뺄 수 있는지(`removable`)를 `teamRemoval` 로 함께 주고, 화면은 그 값으로 「팀에서 빼기」를 보인다.
 *    「전체」 팀의 코디네이터(하모니)도 빼지 못한다(2026-11-10, 커널의 `removeTeamMember` 가 `managed` 로 거절한다).
 * ⚠ 창의 사람(`me`)을 함께 준다. 화면이 「나」를 팀원으로 더할 때 쓴다. 로그인이 들어오면 세션의 사람이 된다.
 */
export const GET = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    await connection();

    const team = await getTeam((await params).id, kernel);

    if (team === undefined)
    {
        return Response.json({ error: "팀이 없어요." }, { status: 404 });
    }

    const [projects, names] = await Promise.all([listProjects(kernel), actorNames(kernel)]);

    return Response.json({
        team: { id: team.id, name: team.name, createdAt: team.createdAt, visibility: team.visibility ?? "public", everyone: isEveryoneTeam(team), lead: leadName(team, names), ...(team.leadInstanceId === undefined ? {} : { leadInstanceId: team.leadInstanceId }) },
        members: team.members.map((member) => ({ ...named(member, names), joinedAt: member.joinedAt, removable: teamRemoval(team, member).kind === "ok" && !(isEveryoneTeam(team) && member.type === "instance" && member.instanceId === team.leadInstanceId) })),
        projects: projects
            .filter((project) => project.teamIds.includes(team.id))
            .map((project) => ({ id: project.id, name: project.name, createdAt: project.createdAt, origin: project.originTeamId === team.id })),
        me: { type: "user", userId: personOf(kernel)?.userId ?? "", name: personOf(kernel)?.name ?? "" },
    });
});
