import { connection } from "next/server";

import { sessionStats } from "@os-playground/kernel";

import { asPerson } from "../_lib/kernel";

const DAY_MS = 86_400_000;

/**
 * 고용한 에이전트로 연 세션의 사용량 수치(개요 · 세션 목록 · 관찰 가능성이 읽는다). `?days=` 일 안에 활동한 세션을 새것부터 준다(기본 30일, 최대 90일).
 *
 * ⚠ 읽기만 한다. 보는 판정은 세션 목록과 같고(커널의 `visibleRecords`), 이벤트 DB 에서 접은 수치라 내용은 싣지 않는다.
 */
export const GET = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    const asked = Number(new URL(request.url).searchParams.get("days") ?? "30");
    const days = Number.isInteger(asked) && asked >= 1 && asked <= 90 ? asked : 30;

    return Response.json(await sessionStats(kernel, { since: new Date(Date.now() - days * DAY_MS).toISOString() }));
});
