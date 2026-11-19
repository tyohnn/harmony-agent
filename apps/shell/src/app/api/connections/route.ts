import { connection } from "next/server";

import { connectionsFor } from "@os-playground/kernel";

import { asPerson } from "../_lib/kernel";

/**
 * 앱의 연결을 모아 본다. 호출한 사람이 추가한 앱마다 그 사람의 연결이다(`?for=me`). 지켜지는 앱만 싣는다.
 *
 * ⚠ 답에는 토큰도 봉인한 글도 없다. 상태와 그 줄을 호출한 사람이 맺고 끊을 수 있는지뿐이다.
 * ⚠ 연결은 사람마다만이다(2026-11-18). 채널의 연결(`?for=team:…`)은 걷어 404 다.
 */
export const GET = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    const target = new URL(request.url).searchParams.get("for") ?? "me";
    const found = target === "me" ? await connectionsFor(kernel) : undefined;

    return found === undefined ? Response.json({ error: "찾을 수 없어요." }, { status: 404 }) : Response.json(found);
});
