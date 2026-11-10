import { addStandaloneSkill } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";

/** 게시된 독립 스킬을 이 조직의 독립 스킬로 복사한다. 조직 소유자만(403), 이름이 겹치면 409 */
export const POST = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const added = await addStandaloneSkill((await params).id, kernel);

    return added.ok ? Response.json({ skillId: added.value.skillId }, { status: 201 }) : Response.json({ error: added.reason }, { status: added.status });
});
