import { connection } from "next/server";
import { Option, Schema } from "effect";

import { Actor, ChannelVisibility, purposeVerdict } from "@os-playground/agents";
import { listProjects, openProject } from "@os-playground/kernel";

import { asPerson } from "../_lib/kernel";

/**
 * 프로젝트 목록과 새 프로젝트.
 *
 * ⚠ 프로젝트는 연 팀(`originTeamId`)과 함께 열거나 팀 없이 연다(`openProject`). 함께할 팀과 코디네이터를 선택할 수 있고, 코디네이터를 선택하지 않으면
 *    연 팀의 팀 코디네이터가 맡는다. 연 팀 없이 열 때는 코디네이터 에이전트를 꼭 선택해야 하고 아니면 400 이다
 *    (`docs/decisions/2026-11-06-프로젝트의-코디네이터는-에이전트만-맡는다.md` · `2026-11-09-팀-없이도-프로젝트를-열-수-있다.md`).
 * ⚠ 없는 팀이 섞이면 404 이다. 코디네이터로 사람이나 함께하는 팀 밖의 에이전트를 선택했거나, 선택하지 않았는데 연 팀에 팀 코디네이터가 없으면 400 이다.
 *    목적(`purpose`)은 비워도 되고 200자를 넘으면 400 이다.
 * ⚠ 목록은 호출한 사람이 볼 수 있는 프로젝트만 준다(12b). 공개 여부(`visibility`)를 선택하지 않으면 공개이고, 연 사람이 참여한 이가 아니면 초대된다.
 */
const Body = Schema.Struct({
    name: Schema.String,
    originTeamId: Schema.optionalKey(Schema.String),
    teamIds: Schema.optionalKey(Schema.Array(Schema.String)),
    coordinator: Schema.optionalKey(Actor),
    visibility: Schema.optionalKey(ChannelVisibility),
    purpose: Schema.optionalKey(Schema.String),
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

    const { name, originTeamId, teamIds, coordinator, visibility } = body.value;
    const purpose = purposeVerdict(body.value.purpose ?? "");

    if (purpose.kind === "too_long")
    {
        return Response.json({ error: `목적은 ${purpose.limit}자까지 적을 수 있어요.` }, { status: 400 });
    }

    // ⚠ 연 팀 없이도 열 수 있다(2026-11-09). 그때는 코디네이터 에이전트를 꼭 선택해야 한다
    const origin = originTeamId === undefined || originTeamId === "" ? undefined : originTeamId;
    const opened = await openProject({ name, ...(origin === undefined ? {} : { originTeamId: origin }), teamIds: teamIds ?? [], purpose: purpose.purpose, ...(coordinator === undefined ? {} : { coordinator }), ...(visibility === undefined ? {} : { visibility }) }, kernel);

    switch (opened.kind)
    {
        case "opened":
            return Response.json(opened.project, { status: 201 });
        case "unknown_team":
            return Response.json({ error: "선택한 팀을 찾지 못했어요. 창을 다시 열어 팀을 선택해 주세요." }, { status: 404 });
        case "outsider_coordinator":
            return Response.json({ error: origin === undefined ? "이 에이전트는 코디네이터를 맡을 수 없어요. 다른 에이전트를 선택해 주세요." : "코디네이터는 함께하는 팀의 에이전트 가운데서 선택해 주세요." }, { status: 400 });
        case "human_coordinator":
            return Response.json({ error: "코디네이터는 에이전트만 맡을 수 있어요. 에이전트를 선택해 주세요." }, { status: 400 });
        case "no_coordinator":
            return Response.json({ error: origin === undefined ? "팀 없이 열려면 코디네이터로 맡을 에이전트를 선택해 주세요." : "이 팀에는 팀 코디네이터가 없어요. 코디네이터를 선택하거나 팀 코디네이터를 정한 뒤 열어 주세요." }, { status: 400 });
        case "long_purpose":
            return Response.json({ error: `목적은 ${opened.limit}자까지 적을 수 있어요.` }, { status: 400 });
        case "no_maker":
            return Response.json({ error: "로그인한 사람만 프로젝트를 만들 수 있어요." }, { status: 403 });
        case "coordinator_taken":
            return Response.json({ error: "이 코디네이터는 다른 사람이 만든 프로젝트를 맡고 있어요. 다른 에이전트를 선택해 주세요." }, { status: 409 });
    }
});
