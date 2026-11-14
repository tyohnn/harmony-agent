import { connection } from "next/server";

import { mentionCandidates } from "@os-playground/kernel";

import { asPerson } from "../_lib/kernel";

/**
 * 입력칸의 `@` 목록. 호출한 사람이 읽을 수 있는 파일 · 볼 수 있는 채널, 그리고 그 배포(`?instance=`, 주지 않으면 하모니)와의 DM 에서 끄지 않은 설치한 앱이다
 */
export const GET = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    const instance = new URL(request.url).searchParams.get("instance");

    return Response.json(await mentionCandidates(kernel, instance === null || instance === "" ? undefined : instance));
});
