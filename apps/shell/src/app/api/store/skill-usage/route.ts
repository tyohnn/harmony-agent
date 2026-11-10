import { connection } from "next/server";

import { storeSkillUsage } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";

/**
 * 스토어 앱마다 사용 현황(스킬 탐색의 「많이 사용됨」 정렬과 상세의 「도입률」 · 「활동」). `usage` 는 이 조직의 최근 30일이고
 * `popularity` 는 모든 조직의 합이다. 앱 번호가 열쇠이고 호출 기록이 없는 앱은 싣지 않는다.
 */
export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    return Response.json(await storeSkillUsage(kernel));
});
