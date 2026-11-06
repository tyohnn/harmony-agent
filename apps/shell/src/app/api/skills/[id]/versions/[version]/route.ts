import { Option, Schema } from "effect";

import { decideOrgSkillVersion } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";

/**
 * 제안 하나를 승인하거나 거절한다. 스킬을 만든 사람이나 조직 소유자만 한다. 이미 정한 제안은 409 다.
 */
const Body = Schema.Struct({ decision: Schema.Literals(["approved", "rejected"]) });

export const POST = asPerson(async (request, { params }: { params: Promise<{ id: string; version: string }> }, kernel): Promise<Response> =>
{
    const { id, version } = await params;
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));
    const number = Number(version);

    if (Option.isNone(body) || !Number.isInteger(number))
    {
        return Response.json({ error: "승인할지 거절할지 알려 주세요." }, { status: 400 });
    }

    const decided = await decideOrgSkillVersion(id, number, body.value.decision, kernel);

    return decided.ok ? Response.json({ version: decided.value.version, status: decided.value.status }) : Response.json({ error: decided.reason }, { status: decided.status });
});
