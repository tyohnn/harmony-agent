import { connection } from "next/server";

import { storeApps } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";

/**
 * 스토어의 앱 탭(7c-4). 게시된 앱과 설치한 조직의 수, 그리고 이 조직이 설치했는지 · 새 버전이 있는지다.
 */
export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    return Response.json(await storeApps(kernel));
});
