import { Option, Schema } from "effect";

import { getTeam, setTeamLead } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 팀 코디네이터를 정하거나 비운다(`instanceId: null`). 팀 코디네이터는 그 팀의 에이전트 팀원 가운데 하나다.
 *
 * ⚠ 팀원이 아닌 배포된 에이전트를 선택하면 400 이다. 팀 밖의 배포된 에이전트를 팀 코디네이터로 두려면 먼저 팀원으로 더한다.
 * ⚠ 「전체」 팀의 코디네이터는 하모니이고 운영이 정한다(2026-11-10). 바꾸거나 비우면 409 다.
 */
const Body = Schema.Struct({ instanceId: Schema.NullOr(Schema.String) });

export const PUT = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const { id } = await params;
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "팀 코디네이터로 둘 배포된 에이전트를 선택해 주세요." }, { status: 400 });
    }

    if (await getTeam(id, kernel) === undefined)
    {
        return Response.json({ error: "팀이 없어요." }, { status: 404 });
    }

    const team = await setTeamLead(id, body.value.instanceId, kernel);

    if (team === "managed")
    {
        return Response.json({ error: "「전체」 팀의 코디네이터는 하모니예요." }, { status: 409 });
    }

    return team === undefined ? Response.json({ error: "팀의 에이전트 팀원만 팀 코디네이터가 될 수 있어요." }, { status: 400 }) : Response.json(team);
});
