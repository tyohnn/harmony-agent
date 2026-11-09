import { connection } from "next/server";

import { mentionCandidates } from "@os-playground/kernel";

import { asPerson } from "../_lib/kernel";

/** 입력칸의 `@` 목록. 부른 사람이 읽을 수 있는 파일 · 볼 수 있는 채널 · 설치한 앱이다 */
export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    return Response.json(await mentionCandidates(kernel));
});
