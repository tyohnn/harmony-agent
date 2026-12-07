import { addOrgApp, listOrgSkills, orgAppRow, removeApp } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";
import { orgAppJson } from "../../_lib/rows";

type Params = { params: Promise<{ id: string }> };

/**
 * 조직 앱을 내 목록에 추가하고 빼기(2026-11-18). 조직 앱도 사람마다 추가하고, 만든 사람의 목록에는 만들 때 함께 선다.
 * `PUT` 은 추가(이미 추가했으면 그대로)이고 보관한 앱 · 없는 앱은 404, 같은 번호의 다른 앱을 이미 추가했으면 409 다. `DELETE` 는 내 목록에서 빼고
 * 내 연결을 걷는다. 조직 앱 자체는 그대로다(보관은 `DELETE /api/org-apps/[id]`).
 */
export const PUT = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    const id = (await params).id;
    const added = await addOrgApp(id, kernel);

    if (!added.ok)
    {
        return Response.json({ error: added.reason }, { status: added.status });
    }

    const [row, skills] = await Promise.all([orgAppRow(id, kernel), listOrgSkills(kernel)]);

    return row === undefined
        ? Response.json({ error: "앱을 찾지 못했어요." }, { status: 404 })
        : Response.json(orgAppJson(row, skills.filter((summary) => summary.skill.appId === id).length));
});

export const DELETE = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
    (await removeApp((await params).id, kernel)) ? Response.json({ removed: true }) : Response.json({ error: "내 목록에 추가한 앱이 아니에요." }, { status: 404 }));
