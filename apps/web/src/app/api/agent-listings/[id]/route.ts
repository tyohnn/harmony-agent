import { connection } from "next/server";

import { listingView, withdrawAgentListing } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";

/**
 * 조직에 공유된 에이전트 하나(2026-11-23). 고용 화면이 읽는다: 공유한 버전의 설정 · 이 에이전트가 쓰는 앱과 내가 추가했는지.
 * 지우면 공유를 거둔다(올린 사람만). 이미 고용한 에이전트는 그 버전으로 계속 돈다.
 *
 * ⚠ 볼 수 없는 게시본(다른 조직의 것 · 남이 거둔 것)과 남의 게시본을 거두는 것은 404 다.
 */
type Params = { params: Promise<{ id: string }> };

export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const view = await listingView((await params).id, kernel);

    if (view === undefined)
    {
        return Response.json({ error: "공유가 끝난 에이전트예요. 목록에서 다시 골라 주세요." }, { status: 404 });
    }

    const { listing } = view;

    return Response.json({
        listing: {
            id: listing.id,
            name: listing.name,
            ...(listing.description === undefined ? {} : { description: listing.description }),
            version: listing.version,
            status: listing.status,
            publishedAt: listing.publishedAt,
        },
        config: view.config,
        mine: view.mine,
        apps: view.apps,
    });
});

export const DELETE = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    const withdrawn = await withdrawAgentListing((await params).id, kernel);

    return withdrawn === undefined ? Response.json({ error: "공유가 끝난 에이전트예요. 목록에서 다시 골라 주세요." }, { status: 404 }) : Response.json(withdrawn);
});
