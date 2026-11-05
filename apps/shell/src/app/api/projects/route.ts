import { connection } from "next/server";
import { Option, Schema } from "effect";

import { Actor } from "@os-playground/agents";
import { createProject, listProjects, openProject } from "@os-playground/kernel";

import { asPerson } from "../_lib/kernel";

/**
 * 프로젝트 목록과 새 프로젝트.
 *
 * ⚠ 연 팀(`originTeamId`)을 주면 팀과 함께 연다(`openProject`). 함께할 팀과 진행 담당을 고를 수 있고, 진행 담당을 고르지 않으면
 *    연 팀의 팀장이 맡는다. 연 팀을 주지 않으면 9단계까지처럼 팀 없이 연다.
 * ⚠ 없는 팀이 섞이면 404, 함께하는 팀 밖의 진행 담당이면 400 이다.
 */
const Body = Schema.Struct({
    name: Schema.String,
    originTeamId: Schema.optionalKey(Schema.String),
    teamIds: Schema.optionalKey(Schema.Array(Schema.String)),
    coordinator: Schema.optionalKey(Actor),
});

export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    return Response.json((await listProjects(kernel)).map(({ messages: _messages, ...project }) => project));
});

export const POST = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body) || body.value.name.trim() === "")
    {
        return Response.json({ error: "프로젝트 이름을 적어 주세요." }, { status: 400 });
    }

    const { name, originTeamId, teamIds, coordinator } = body.value;

    if (originTeamId === undefined)
    {
        return Response.json(await createProject(name, kernel), { status: 201 });
    }

    const opened = await openProject({ name, originTeamId, teamIds: teamIds ?? [], ...(coordinator === undefined ? {} : { coordinator }) }, kernel);

    switch (opened.kind)
    {
        case "opened":
            return Response.json(opened.project, { status: 201 });
        case "unknown_team":
            return Response.json({ error: "고른 팀을 찾지 못했어요. 팀 목록을 새로 열어 다시 골라 주세요." }, { status: 404 });
        case "outsider_coordinator":
            return Response.json({ error: "진행 담당은 함께하는 팀의 팀원 가운데서 골라 주세요." }, { status: 400 });
    }
});
