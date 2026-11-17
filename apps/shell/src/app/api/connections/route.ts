import { connection } from "next/server";

import { connectionsFor } from "@os-playground/kernel";

import { asPerson } from "../_lib/kernel";

/**
 * 앱의 연결을 모아 본다. `?for=me` 는 호출한 사람의 연결(앱 › 내 연결), `?for=team:<번호>` · `?for=project:<번호>` 는 그 채널의 턴이 쓰는
 * 연결(비공개 채널은 그 채널, 공개 채널은 조직 전체)이다. 지켜지는 앱만 담는다.
 *
 * ⚠ 답에는 토큰도 봉인한 문자열도 없다. 상태와 그 줄을 호출한 사람이 맺고 끊을 수 있는지뿐이다.
 * ⚠ 볼 수 없는 채널은 없는 것으로 답한다(404).
 */
export const GET = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    const found = await connectionsFor(new URL(request.url).searchParams.get("for") ?? "me", kernel);

    return found === undefined ? Response.json({ error: "찾을 수 없어요." }, { status: 404 }) : Response.json(found);
});
