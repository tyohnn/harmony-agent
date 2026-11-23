import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { AgentExplore } from "./_components/AgentExplore";
import { loadAgentList, loadSharedAgents } from "./_lib/loadAgents";

export const metadata: Metadata = { title: "에이전트" };

/** 에이전트 탐색. 내 에이전트와 우리 조직에 공유된 에이전트는 서버가 읽고, 오는 동안에는 템플릿이 먼저 선 같은 화면이 기다린다 */
export default function Page()
{
    return <PageTransition><Suspense fallback={<AgentExplore agents={null} shared={[]} />}><AgentList /></Suspense></PageTransition>;
}

async function AgentList()
{
    const [agents, shared] = await Promise.all([loadAgentList(), loadSharedAgents()]);

    return <AgentExplore agents={agents} shared={shared} />;
}
