import { connection } from "next/server";

import { membersPage } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";

/**
 * 지금 조직의 구성원과 기다리는 초대(12c). 기다리는 초대와 다루는 단추는 소유자에게만 선다(`canManage`). 들어온 사람의 번호(`me`)도 싣는다.
 */
export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    return Response.json({ ...await membersPage(kernel), me: kernel.principal.kind === "person" ? kernel.principal.userId : "" });
});
