import { connection } from "next/server";

import { storeConnectors } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";

/**
 * 스토어의 커넥터 탭(7c-1). 운영 카탈로그와 호출한 사람이 등록한 커넥터, 그리고 이 조직에 설치했는지다.
 *
 * ⚠ 처음 호출할 때 커널이 기본 카탈로그를 DB 에 넣는다. 바깥 서버는 두드리지 않는다.
 */
export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    return Response.json(await storeConnectors(kernel));
});
