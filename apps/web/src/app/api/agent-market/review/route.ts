import { connection } from "next/server";

import { marketReviewQueue } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";

/** 심사를 기다리는 마켓 게시본(2026-11-23). 심사자만 본다(아니면 403). 심사할 버전의 설정을 함께 싣는다. 스킬 심사와 같은 심사자(`isReviewer`)다 */
export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    const queue = await marketReviewQueue(kernel);

    return queue.ok ? Response.json(queue.value) : Response.json({ error: queue.reason }, { status: queue.status });
});
