import { connection } from "next/server";

import { skillReviewQueue } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";

/** 심사를 기다리는 독립 스킬. 심사자만 본다(아니면 403). 버전의 텍스트는 심사에 쓰이므로 파일 내용도 담는다 */
export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    const queue = await skillReviewQueue(kernel);

    return queue.ok ? Response.json(queue.value) : Response.json({ error: queue.reason }, { status: queue.status });
});
