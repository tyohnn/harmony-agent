import { connection } from "next/server";

import { capabilities } from "@os-playground/kernel";

/** 입력칸의 슬래시 명령과 커넥터. 가장 늦은 세션이 SDK 에서 받은 것이다 */
export async function GET(): Promise<Response>
{
    await connection();

    return Response.json(await capabilities());
}
