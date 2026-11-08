import { connection } from "next/server";

import { createVault, listVaults } from "@os-playground/kernel";

import { asPerson } from "../_lib/kernel";
import { nameOf, respond } from "./_lib/respond";

/**
 * 자격 증명 금고의 목록과 만들기. 목록은 만든 차례이고 보관한 금고도 들며, 줄마다 만든 사람의 이름과 보관하지 않은 자격 증명의 수를 싣는다.
 */
export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    return Response.json(await listVaults(kernel));
});

export const POST = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    const name = await nameOf(request);

    return name === undefined ? Response.json({ error: "금고 이름을 적어 주세요." }, { status: 400 }) : respond(await createVault(name, kernel), 201);
});
