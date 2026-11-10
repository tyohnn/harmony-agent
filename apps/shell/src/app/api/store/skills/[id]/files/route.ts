import { connection } from "next/server";

import { standaloneFiles } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";

/** 게시된 독립 스킬의 파일(내용 탭). 게시되지 않은 줄은 404 다 */
export const GET = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    await connection();

    const found = await standaloneFiles((await params).id, kernel);

    return found === undefined ? Response.json({ error: "스토어에서 스킬을 찾지 못했어요." }, { status: 404 }) : Response.json(found);
});
