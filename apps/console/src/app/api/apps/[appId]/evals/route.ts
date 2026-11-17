import { connection } from "next/server";

import { evalRunnerFor, evalSet } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 앱 하나의 평가 세트(7d-4): 케이스 · 최근 실행 10개(지난 실행과 비교한 바뀜) · 버전 · 지금 선택할 수 있는 실행기(`runner`, 없으면 `null`).
 * 내 패키지가 아니면 404 다.
 */
type Params = { params: Promise<{ appId: string }> };

export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const set = await evalSet((await params).appId, kernel);

    return set === undefined ? Response.json({ error: "내 앱에서 찾지 못했어요." }, { status: 404 }) : Response.json({ ...set, runner: evalRunnerFor(kernel)?.kind ?? null });
});
