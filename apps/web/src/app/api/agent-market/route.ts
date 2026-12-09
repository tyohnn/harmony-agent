import { connection } from "next/server";

import { marketListings } from "@os-playground/kernel";

import { asPerson } from "../_lib/kernel";

/**
 * 마켓플레이스에 서 있는 에이전트(2026-11-23). 모든 조직의 심사를 통과한 게시본과 운영이 올린 게시본이다. 탐색의 갈래 · 추천 · 검색이 읽는다.
 *
 * ⚠ 줄은 게시본의 이름 · 설명 · 갈래 · 서 있는 버전 · 올린 쪽의 이름(조직 이름이나 「기본 제공」) · 내가 올렸는지만 싣는다. 올린 사람과 원본 정의의 번호는 싣지 않는다.
 */
export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    return Response.json(await marketListings(kernel));
});
