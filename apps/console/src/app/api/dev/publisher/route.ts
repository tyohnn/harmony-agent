import { connection } from "next/server";

import { myPublisher, savePublisherProfile } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";

/**
 * 호출한 사람의 개발자 프로필(7c). 없으면 `null` 이고, `PUT` 으로 만들거나 고친다. 사람 하나에 하나다.
 */
export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    return Response.json((await myPublisher(kernel)) ?? null);
});

export const PUT = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    const saved = await savePublisherProfile(await request.json().catch(() => null), kernel);

    return saved.ok ? Response.json(saved.publisher) : Response.json({ error: saved.reason }, { status: saved.status });
});
