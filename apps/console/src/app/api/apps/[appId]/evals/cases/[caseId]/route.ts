import { removeEvalCase } from "@os-playground/kernel";

import { asPerson } from "../../../../../_lib/kernel";

/** 평가 케이스 하나를 삭제한다. 내 패키지의 케이스가 아니면 404 다 */
type Params = { params: Promise<{ appId: string; caseId: string }> };

export const DELETE = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    const { appId, caseId } = await params;

    return (await removeEvalCase(appId, caseId, kernel)) ? Response.json({ ok: true }) : Response.json({ error: "케이스를 찾지 못했어요." }, { status: 404 });
});
