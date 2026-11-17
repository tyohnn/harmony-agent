import { connection } from "next/server";

import { consoleAnalytics } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 앱 하나의 애널리틱스(7d-2). 설치한 조직들의 집계만 준다. 내 패키지가 아니면 404 다.
 *
 * ⚠ 기간(`?days=`)은 7 · 30 · 90 가운데 하나이고, 다른 값은 30 으로 본다.
 */
type Params = { params: Promise<{ appId: string }> };

const DAYS = new Set([7, 30, 90]);

export const GET = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const asked = Number(new URL(request.url).searchParams.get("days"));
    const result = await consoleAnalytics((await params).appId, kernel, new Date(), DAYS.has(asked) ? asked : 30);

    return result === undefined ? Response.json({ error: "내 앱에서 찾지 못했어요." }, { status: 404 }) : Response.json(result);
});
