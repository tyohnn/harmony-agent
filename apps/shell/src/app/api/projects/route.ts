import { connection } from "next/server";
import { Option, Schema } from "effect";

import { Actor, ChannelVisibility, purposeVerdict } from "@os-playground/agents";
import { listProjects, openProject } from "@os-playground/kernel";

import { asPerson } from "../_lib/kernel";

/**
 * 프로젝트 목록과 새 프로젝트.
 *
 * ⚠ 프로젝트는 연 팀(`originTeamId`)과 함께 열거나 팀 없이 연다(`openProject`). **코디네이터는 늘 그 조직의 하모니다**(2026-11-17,
 *    `docs/decisions/2026-11-17-사이드바에는-프로젝트만-카드로-세운다.md`). 코디네이터를 넘기면 400 이다.
 * ⚠ 없는 팀이 섞이면 404 이다. 목적(`purpose`)은 비워도 되고 200자를 넘으면 400 이다.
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

    // ⚠ 연 팀 없이도 열 수 있다(2026-11-09). 코디네이터는 고르지 않는다(2026-11-17)
    const origin = originTeamId === undefined || originTeamId === "" ? undefined : originTeamId;
    const opened = await openProject({ name, ...(origin === undefined ? {} : { originTeamId: origin }), teamIds: teamIds ?? [], purpose: purpose.purpose, ...(coordinator === undefined ? {} : { coordinator }), ...(visibility === undefined ? {} : { visibility }) }, kernel);

    switch (opened.kind)
    {
        case "opened":
            return Response.json(opened.project, { status: 201 });
        case "unknown_team":
            return Response.json({ error: "선택한 팀을 찾지 못했어요. 창을 다시 열어 팀을 선택해 주세요." }, { status: 404 });
        case "coordinator_fixed":
            return Response.json({ error: "프로젝트의 코디네이터는 늘 하모니예요. 코디네이터를 빼고 다시 보내 주세요." }, { status: 400 });
        case "no_coordinator":
            return Response.json({ error: "이 조직에 하모니가 없어 프로젝트를 열 수 없어요." }, { status: 409 });
        case "long_purpose":
            return Response.json({ error: `목적은 ${opened.limit}자까지 적을 수 있어요.` }, { status: 400 });
        case "no_maker":
            return Response.json({ error: "로그인한 사람만 프로젝트를 만들 수 있어요." }, { status: 403 });
    }
});
