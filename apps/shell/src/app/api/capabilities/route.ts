import { connection } from "next/server";

import { capabilities } from "@os-playground/kernel";

import { asPerson } from "../_lib/kernel";

/** 입력칸의 슬래시 명령과 커넥터. 가장 늦은 세션이 SDK 에서 받은 것이다 */
export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    return Response.json(await capabilities(kernel));
});
