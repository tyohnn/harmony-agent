import { completeDmThread } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * DM 스레드의 「완료하기」(2026-11-08). 스레드를 끝내고 DM 에 알림만 붙인다(실행하지 않는다). DM 을 연 사람만 누르고, 남의 스레드 · DM 스레드가 아닌
 * 세션은 404 다.
 */
export const POST = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const completed = await completeDmThread((await params).id, kernel);

    return completed.kind === "missing" ? Response.json({ error: "스레드가 없어요." }, { status: 404 }) : Response.json(completed);
});
