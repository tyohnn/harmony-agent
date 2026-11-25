import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { AgentExplore } from "./_components/AgentExplore";
import { loadAgentList, loadMarketAgents, loadSharedAgents } from "./_lib/loadAgents";

export const metadata: Metadata = { title: "에이전트" };

/** 에이전트 탐색. 내 에이전트 · 우리 조직에 공유된 에이전트 · 마켓플레이스의 에이전트(2026-11-23)는 서버가 함께 읽고, 오는 동안에는 같은 화면이 막대로 기다린다 */
export default function Page()
{
    return <PageTransition><Suspense fallback={<AgentExplore agents={null} shared={[]} market={[]} />}><AgentList /></Suspense></PageTransition>;
}

async function AgentList()
{
    const [agents, shared, market] = await Promise.all([loadAgentList(), loadSharedAgents(), loadMarketAgents()]);

    return <AgentExplore agents={agents} shared={shared} market={market} />;
}
