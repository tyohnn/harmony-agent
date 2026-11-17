import { connection } from "next/server";
import { Option, Schema } from "effect";

import { ChannelVisibility, isEveryoneTeam, purposeVerdict } from "@os-playground/agents";
import { createTeam, listTeams } from "@os-playground/kernel";

import { actorNames, leadName } from "../_lib/people";
import { asPerson } from "../_lib/kernel";

/**
 * 팀 목록과 새 팀. 팀을 만들면 팀 공간이 함께 선다(`@os-playground/kernel` 의 `createTeam`).
 *
 * ⚠ 누가 팀을 만들 수 있는지는 아직 판정하지 않는다. 셸의 사람 하나만 호출한다(`docs/decisions/2026-11-05-팀-프로젝트-드라이브-v0-의-표.md`).
 * ⚠ 목록은 호출한 사람이 볼 수 있는 팀만 준다(12b). 만들 때 공개 여부(`visibility`)를 선택하지 않으면 공개이고, 만든 사람이 첫 팀원이다.
 * ⚠ 목적(`purpose`)은 비워도 되고 200자를 넘으면 400 이다.
 */
const Body = Schema.Struct({ name: Schema.String, visibility: Schema.optionalKey(ChannelVisibility), purpose: Schema.optionalKey(Schema.String) });

export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    const [teams, names] = await Promise.all([listTeams(kernel), actorNames(kernel)]);

    return Response.json(teams.map((team) => ({ id: team.id, name: team.name, createdAt: team.createdAt, visibility: team.visibility ?? "public", members: team.members.length, lead: leadName(team, names), everyone: isEveryoneTeam(team) })));
});

export const POST = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));
    const purpose = purposeVerdict(Option.isNone(body) ? "" : body.value.purpose ?? "");

    if (purpose.kind === "too_long")
    {
        return Response.json({ error: `목적은 ${purpose.limit}자까지 적을 수 있어요.` }, { status: 400 });
    }

    const team = Option.isNone(body) ? undefined : await createTeam(body.value.name, kernel, new Date(), { purpose: purpose.purpose, ...(body.value.visibility === undefined ? {} : { visibility: body.value.visibility }) });

    return team === undefined ? Response.json({ error: "팀 이름을 적어 주세요." }, { status: 400 }) : Response.json(team, { status: 201 });
});
