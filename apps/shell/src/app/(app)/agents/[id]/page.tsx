import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { AgentDetailPending, AgentDetailScreen } from "../_components/AgentDetailScreen";
import { loadAgentDetail, loadAgentList, loadTenantToolPermissions } from "../_lib/loadAgents";

export const metadata: Metadata = { title: "에이전트" };

/** ⚠ `params` 는 기다리지 않고 넘긴다. `<Suspense>` 안의 서버 컴포넌트가 기다려 읽고 화면에 값으로 넘긴다(`.claude/rules/data-fetching.md`) */
export default function Page({ params }: { readonly params: Promise<{ id: string }> })
{
    return <PageTransition><Suspense fallback={<AgentDetailPending />}><Detail params={params} /></Suspense></PageTransition>;
}

async function Detail({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = await params;

    const [detail, agents, org] = await Promise.all([loadAgentDetail(id), loadAgentList(), loadTenantToolPermissions()]);

    return <AgentDetailScreen key={id} id={id} detail={detail} agents={agents} org={org} />;
}
