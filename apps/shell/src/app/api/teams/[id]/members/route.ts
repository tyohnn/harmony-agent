import { Option, Schema } from "effect";

import { Actor } from "@os-playground/agents";
import { addTeamMember, getTeam, removeTeamMember } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 팀원 더하기와 제거. 팀원은 조직의 사람이나 고용한 배포된 에이전트다.
 *
 * ⚠ 조직 밖의 사람이나 없는 배포된 에이전트는 더하지 않는다(400). 하모니는 DM 에서만 일해 409 다(2026-11-08). 팀 코디네이터를 빼면 팀 코디네이터 자리가 빈다.
 * ⚠ 「전체」 팀에서는 사람을 빼지 못한다(409). 조직에서 빼면 함께 빠진다.
 */
const Body = Schema.Struct({ member: Actor });

type Params = { params: Promise<{ id: string }> };

const readBody = async (request: Request): Promise<Actor | undefined> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    return Option.isNone(body) ? undefined : body.value.member;
};

export const POST = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const { id } = await params;
    const member = await readBody(request);

    if (member === undefined)
    {
        return Response.json({ error: "더할 팀원을 선택해 주세요." }, { status: 400 });
    }

    if (await getTeam(id, kernel) === undefined)
    {
        return Response.json({ error: "팀이 없어요." }, { status: 404 });
    }

    const team = await addTeamMember(id, member, kernel);

    if (team === "managed")
    {
        return Response.json({ error: "하모니는 「전체」 팀에만 들어갈 수 있어요." }, { status: 409 });
    }

    return team === undefined ? Response.json({ error: "조직의 사람이나 배포된 에이전트만 팀원이 될 수 있어요." }, { status: 400 }) : Response.json(team, { status: 201 });
});

export const DELETE = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const member = await readBody(request);

    if (member === undefined)
    {
        return Response.json({ error: "뺄 팀원을 선택해 주세요." }, { status: 400 });
    }

    const removal = await removeTeamMember((await params).id, member, kernel);

    switch (removal.kind)
    {
        case "missing":
            return Response.json({ error: "팀이 없어요." }, { status: 404 });
        case "everyone":
            return Response.json({ error: "「전체」 팀에서는 사람을 제거할 수 없어요. 조직에서 빼면 함께 빠져요." }, { status: 409 });
        case "managed":
            return Response.json({ error: "하모니는 「전체」 팀에서 제거할 수 없어요." }, { status: 409 });
        case "removed":
            return Response.json(removal.team);
    }
});
