"use server";

import { Schema } from "effect";
import { refresh } from "next/cache";

import { POST as hirePost } from "@/app/api/agent-market/[id]/instances/route";
import { DELETE as marketDelete } from "@/app/api/agent-market/[id]/route";
import { POST as decidePost } from "@/app/api/agent-market/review/[id]/route";
import { POST as publishPost } from "@/app/api/agents/[id]/market/route";
import { OwnMarketRow, type DeploymentDraft } from "@/lib/agentsApi";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";

import { readRoute } from "./route";

/**
 * 에이전트 마켓플레이스(Server Action, 2026-11-23). 에이전트 상세의 「마켓플레이스에 게시하기」 · 「새 버전을 …」 · 「내리기」, 마켓 에이전트의 「고용하기」,
 * 심사 화면의 「통과」 · 「거절」이 호출한다. 창구의 처리기를 그대로 호출해 관문과 판정이 창구와 한 길이다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ 그 자리에서 바꾸는 것(게시 · 내리기 · 심사)은 서버가 다시 그린다. 고용하기는 끝나면 화면이 고용한 에이전트로 옮겨 가므로 다시 그리지 않는다.
 */
const Created = Schema.Struct({ id: Schema.String });

const done = <A>(sent: Sent<A>): Sent<A> =>
{
    refresh();

    return sent;
};

/** 내 에이전트 정의의 지금 버전을 마켓플레이스에 올린다. 올리지 못하면 까닭의 글이 `error` 다(빼야 할 앱 포함) */
export async function publishToMarketAction(agentId: string, categories: ReadonlyArray<string>): Promise<Sent<typeof OwnMarketRow.Type>>
{
    return done(await readRoute(OwnMarketRow, publishPost, paths.agentMarketPublishApi(agentId), { method: "POST", params: { id: agentId }, body: { categories } }));
}

/** 내 마켓 게시본을 내린다. 이미 고용한 에이전트는 그 버전으로 계속 돈다 */
export async function withdrawFromMarketAction(listingId: string): Promise<Sent<typeof OwnMarketRow.Type>>
{
    return done(await readRoute(OwnMarketRow, marketDelete, paths.marketAgentApi(listingId), { method: "DELETE", params: { id: listingId } }));
}

/** 마켓플레이스의 에이전트를 고용한다 */
export async function hireMarketAction(listingId: string, draft: Omit<DeploymentDraft, "agentVersion">): Promise<Sent<typeof Created.Type>>
{
    return readRoute(Created, hirePost, paths.marketHireApi(listingId), { method: "POST", params: { id: listingId }, body: draft });
}

/** 심사. 심사 중인 마지막 버전을 통과시키거나 이유와 함께 거절한다 */
export async function decideMarketAction(listingId: string, review: "approved" | "rejected", reason?: string): Promise<Sent<typeof OwnMarketRow.Type>>
{
    return done(await readRoute(OwnMarketRow, decidePost, paths.marketReviewDecisionApi(listingId), { method: "POST", params: { id: listingId }, body: { review, ...(reason === undefined ? {} : { reason }) } }));
}
