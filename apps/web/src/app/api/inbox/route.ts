import { connection } from "next/server";

import { listInbox } from "@os-playground/kernel";

import { asPerson } from "../_lib/kernel";

/** 조직의 받은편지함(9단계). 최근 것이 앞이고 100개까지다. `?unread=1` 이면 읽지 않은 것만 준다 */
export const GET = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    return Response.json(await listInbox(kernel, { unread: new URL(request.url).searchParams.get("unread") === "1" }));
});
