import { connection } from "next/server";

import { compareTemplateVersions } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 템플릿 두 버전의 차이(`?from=1&to=2`). 버전 내력의 렌더링됨이 그린다. 도메인의 `diffTemplates` 그대로다.
 *
 * ⚠ 없는 템플릿이나 버전이면 404, 버전 번호가 수가 아니면 400 이다.
 */
export const GET = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    await connection();

    const url = new URL(request.url);
    const from = Number(url.searchParams.get("from"));
    const to = Number(url.searchParams.get("to"));

    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < 1)
    {
        return Response.json({ error: "비교할 버전을 선택해 주세요." }, { status: 400 });
    }

    const diff = await compareTemplateVersions((await params).id, from, to, kernel);

    return diff === undefined ? Response.json({ error: "그 버전을 찾지 못했어요." }, { status: 404 }) : Response.json(diff);
});
