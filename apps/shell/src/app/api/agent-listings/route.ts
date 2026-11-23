import { connection } from "next/server";

import { orgListings } from "@os-playground/kernel";

import { asPerson } from "../_lib/kernel";

/**
 * 우리 조직에 공유된 에이전트(2026-11-23). 같은 조직의 게시 중인 게시본이고 내가 올린 것도 선다. 탐색의 「우리 조직」이 읽는다.
 *
 * ⚠ 다른 조직의 게시본과 거둔 게시본은 싣지 않는다. 줄마다 내가 올린 것인지(`mine`)를 단다. 게시한 사람의 번호는 싣지 않는다.
 */
export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    const person = kernel.principal.kind === "person" ? kernel.principal.userId : "";

    return Response.json((await orgListings(kernel)).map((listing) => ({
        id: listing.id,
        name: listing.name,
        ...(listing.description === undefined ? {} : { description: listing.description }),
        version: listing.version,
        mine: listing.publishedBy === person,
    })));
});
