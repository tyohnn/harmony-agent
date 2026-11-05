import { connection } from "next/server";

import { getTeam, listProjects } from "@os-playground/kernel";

import { actorNames, leadName, named } from "../../_lib/people";

/**
 * 팀 하나. 팀원(사람과 배포)의 이름 · 팀장 · 이 팀이 함께하는 프로젝트를 함께 준다.
 *
 * ⚠ 팀원은 들어온 차례이고, 팀장은 팀원 가운데 하나다. 프로젝트는 이 팀이 연 것만이 아니라 함께하는 것을 모두 준다.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response>
{
    await connection();

    const team = await getTeam((await params).id);

    if (team === undefined)
    {
        return Response.json({ error: "팀이 없어요." }, { status: 404 });
    }

    const [projects, names] = await Promise.all([listProjects(), actorNames()]);

    return Response.json({
        team: { id: team.id, name: team.name, createdAt: team.createdAt, lead: leadName(team, names), ...(team.leadInstanceId === undefined ? {} : { leadInstanceId: team.leadInstanceId }) },
        members: team.members.map((member) => ({ ...named(member, names), joinedAt: member.joinedAt })),
        projects: projects
            .filter((project) => project.teamIds.includes(team.id))
            .map((project) => ({ id: project.id, name: project.name, createdAt: project.createdAt, origin: project.originTeamId === team.id })),
    });
}
