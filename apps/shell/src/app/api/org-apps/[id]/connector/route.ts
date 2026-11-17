import { Option, Schema } from "effect";

import { attachAppConnector, listOrgSkills, orgAppRow } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";
import { orgAppJson } from "../../_lib/rows";

type Params = { params: Promise<{ id: string }> };

/**
 * 조직 앱에 커넥터 하나를 잇는다(2026-11-16). 몸은 `{ connector, values?, granted? }` 이고 `connector` 는 스토어 커넥터의 슬러그다.
 * 조직 소유자만 하고(403), 이미 이었거나 보관한 앱은 409, 없는 앱 · 커넥터는 404, 주소의 칸이 비면 400 이다.
 */
const Attach = Schema.Struct({
    connector: Schema.String,
    values: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
    granted: Schema.optionalKey(Schema.Array(Schema.String)),
});

export const POST = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Attach)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "연결할 커넥터를 골라 주세요." }, { status: 400 });
    }

    const id = (await params).id;
    const attached = await attachAppConnector(id, body.value, kernel);

    if (!attached.ok)
    {
        return Response.json({ error: attached.reason }, { status: attached.status });
    }

    const [row, skills] = await Promise.all([orgAppRow(id, kernel), listOrgSkills(kernel)]);

    return row === undefined
        ? Response.json({ error: "앱을 찾지 못했어요." }, { status: 404 })
        : Response.json(orgAppJson(row, skills.filter((summary) => summary.skill.appId === id).length), { status: 201 });
});
