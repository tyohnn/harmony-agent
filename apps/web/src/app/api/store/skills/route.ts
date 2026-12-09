import { connection } from "next/server";

import { standaloneSkills } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";

/** 스토어에 게시된 독립 스킬(탐색에 앱의 스킬과 함께 선다). 추가한 조직의 수와 이 조직이 추가했는지를 싣고 파일은 싣지 않는다 */
export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    return Response.json(await standaloneSkills(kernel));
});
