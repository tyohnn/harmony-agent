import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { AgentExplore } from "./_components/AgentExplore";
import { loadAgentList } from "./_lib/loadAgents";

export const metadata: Metadata = { title: "에이전트" };

/** 에이전트 탐색. 조직의 에이전트 목록은 서버가 읽고, 오는 동안에는 템플릿이 먼저 선 같은 화면이 기다린다 */
export default function Page()
{
    return <PageTransition><Suspense fallback={<AgentExplore agents={null} />}><AgentList /></Suspense></PageTransition>;
}

async function AgentList()
{
    return <AgentExplore agents={await loadAgentList()} />;
}
