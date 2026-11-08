import { connection } from "next/server";

import { listVaultChoices } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";

/** 금고를 고르는 자리(배포 · 세션)의 선택지. 보관하지 않은 금고의 번호 · 이름 · 줄 수뿐이다. */
export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    return Response.json(await listVaultChoices(kernel));
});
