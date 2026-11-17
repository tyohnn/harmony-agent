import { connection } from "next/server";

import { listingFiles } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";

/**
 * 스토어 앱의 파일(스킬 상세의 「내용」 탭). 지금 버전의 스킬 문서(`skills/<이름>/SKILL.md`)을 경로 차례로 준다.
 * 게시되지 않은 앱은 404 다. 게시된 목록은 어느 조직의 사람에게나 열려 있으므로 조직으로 거르지 않는다.
 */
type Params = { params: Promise<{ slug: string }> };

export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const found = await listingFiles((await params).slug, kernel);

    return found === undefined ? Response.json({ error: "스토어에서 앱을 찾지 못했어요." }, { status: 404 }) : Response.json(found);
});
