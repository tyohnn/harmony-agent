import { connection } from "next/server";

import { reviewQueue } from "@os-playground/kernel";

import { asPerson } from "../_lib/kernel";

/**
 * 심사 대기열(7c-3). 심사자만 본다(`OS_REVIEWERS`). 사람이 볼 버전 가운데 낸 것 · 심사 중인 것이고 오래된 것이 앞이다.
 */
export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    const queue = await reviewQueue(kernel);

    return queue === undefined ? Response.json({ error: "심사자만 볼 수 있어요." }, { status: 403 }) : Response.json(queue.map((view) => ({ ...view, account: undefined })));
});
