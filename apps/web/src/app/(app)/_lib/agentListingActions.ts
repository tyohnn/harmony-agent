"use server";

import { Schema } from "effect";
import { refresh } from "next/cache";

import { POST as listingPost } from "@/app/api/agents/[id]/listing/route";
import { POST as sharedHirePost } from "@/app/api/agent-listings/[id]/instances/route";
import { DELETE as sharedDelete } from "@/app/api/agent-listings/[id]/route";
import { POST as updatePost } from "@/app/api/instances/[id]/update/route";
import type { DeploymentDraft } from "@/lib/agentsApi";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";

import { readRoute } from "./route";

/**
 * 에이전트의 조직 공유(Server Action, 2026-11-23). 에이전트 상세의 「조직에 공유」 · 「새 버전 공유」 · 「공유 거두기」, 공유된 에이전트의 「고용하기」,
 * 고용한 에이전트의 「업데이트」가 호출한다. 창구의 처리기를 그대로 호출해 관문과 판정이 창구와 한 길이다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ 그 자리에서 바꾸는 것(공유 · 거두기 · 업데이트)은 실패해도 서버가 다시 그린다. 고용하기는 끝나면 화면이 고용한 에이전트로 옮겨 가므로 다시 그리지 않는다.
 */
const Listing = Schema.Struct({ id: Schema.String, version: Schema.Number });

const Created = Schema.Struct({ id: Schema.String });

const Updated = Schema.Struct({ id: Schema.String, agentVersion: Schema.optionalKey(Schema.Number) });

const done = <A>(sent: Sent<A>): Sent<A> =>
{
    refresh();

    return sent;
};

/** 내 에이전트 정의의 지금 버전을 조직에 공유한다(처음이면 공유, 있으면 새 버전 공유) */
export async function shareAgentAction(agentId: string): Promise<Sent<typeof Listing.Type>>
{
    return done(await readRoute(Listing, listingPost, paths.agentListingApi(agentId), { method: "POST", params: { id: agentId } }));
}

/** 내 공유를 거둔다. 이미 고용한 에이전트는 그 버전으로 계속 돈다 */
export async function withdrawShareAction(listingId: string): Promise<Sent<typeof Listing.Type>>
{
    return done(await readRoute(Listing, sharedDelete, paths.sharedAgentApi(listingId), { method: "DELETE", params: { id: listingId } }));
}

/** 공유된 에이전트를 고용한다 */
export async function hireSharedAction(listingId: string, draft: Omit<DeploymentDraft, "agentVersion">): Promise<Sent<typeof Created.Type>>
{
    return readRoute(Created, sharedHirePost, paths.sharedHireApi(listingId), { method: "POST", params: { id: listingId }, body: draft });
}

/** 공유받아 고용한 에이전트를 공유 중인 새 버전으로 옮긴다 */
export async function updateHiredAction(instanceId: string): Promise<Sent<typeof Updated.Type>>
{
    return done(await readRoute(Updated, updatePost, paths.instanceUpdateApi(instanceId), { method: "POST", params: { id: instanceId } }));
}
