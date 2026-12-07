import { connection } from "next/server";

import { marketListingView, withdrawFromMarket } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";
import { ownMarketRow } from "../../_lib/marketRow";

/**
 * 마켓플레이스의 에이전트 하나(2026-11-23). 고용 화면이 읽는다: 서 있는 버전의 설정 · 이 에이전트가 쓰는 앱과 내가 추가했는지 · 고용할 수 있는지.
 * 지우면 마켓에서 내린다(올린 사람만). 이미 고용한 에이전트는 그 버전으로 계속 돈다.
 *
 * ⚠ 서 있지 않은 게시본(심사 중 · 거절 · 내림)은 올린 사람에게만 보이고 나머지에게는 404 다. 남의 게시본 · 운영의 게시본을 내리는 것도 404 다.
 * ⚠ 다른 조직이 읽으므로 올린 사람 · 원본 정의 · 그 사람의 앱 설치는 싣지 않는다(커널의 `marketListingView`).
 */
type Params = { params: Promise<{ id: string }> };

const GONE = "마켓플레이스에서 찾을 수 없는 에이전트예요. 목록에서 다시 골라 주세요.";

export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const view = await marketListingView((await params).id, kernel);

    return view === undefined ? Response.json({ error: GONE }, { status: 404 }) : Response.json(view);
});

export const DELETE = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    const withdrawn = await withdrawFromMarket((await params).id, kernel);

    return withdrawn === undefined ? Response.json({ error: GONE }, { status: 404 }) : Response.json(ownMarketRow(withdrawn));
});
