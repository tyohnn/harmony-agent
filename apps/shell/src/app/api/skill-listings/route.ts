import { connection } from "next/server";

import { myListings } from "@os-playground/kernel";

import { asPerson } from "../_lib/kernel";

/** 이 조직이 스토어에 업로드한 독립 스킬의 줄(심사 중 · 게시 · 거절 · 거둠). 버전의 텍스트 파일은 담지 않는다 */
export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    return Response.json((await myListings(kernel)).map(({ files, ...row }) => ({ ...row, fileCount: files.length })));
});
