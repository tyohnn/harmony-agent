import { Suspense } from "react";
import type { Metadata } from "next";

import { ManagedAgentNotice } from "@/components/agents/ManagedAgentNotice";
import { PageTransition } from "@/components/screen/PageTransition";
import { isManagedDefinition } from "@/lib/managedAgent";
import { paramsOf } from "@/lib/urlState";

import { AgentDetailPending, AgentDetailScreen } from "../_components/AgentDetailScreen";
import { loadAgentDetail, loadAgentList, loadAppCatalog } from "../_lib/loadAgents";
import { loadAgentTab } from "../_lib/loadTabs";

export const metadata: Metadata = { title: "에이전트" };

/**
 * ⚠ `params` · `searchParams` 는 기다리지 않고 넘긴다. `<Suspense>` 안의 서버 컴포넌트가 기다려 읽고 화면에 값으로 넘긴다(`.claude/rules/data-fetching.md`).
 * ⚠ 탭은 주소(`?tab=` · `?days=`)에 있고 세션 · 관찰 가능성은 그 탭을 열었을 때만 읽는다(`loadTabs.ts`).
 * ⚠ 하모니의 에이전트 정의는 상세 대신 빈 화면이다(2026-11-19). 하모니는 운영이 관리하는 에이전트라 사람이 열어 고치지 않는다.
 */
export default function Page({ params, searchParams }: { readonly params: Promise<{ id: string }>; readonly searchParams: Promise<Record<string, string | string[] | undefined>> })
{
    return <PageTransition><Suspense fallback={<AgentDetailPending />}><Detail params={params} searchParams={searchParams} /></Suspense></PageTransition>;
}

async function Detail({ params, searchParams }: { readonly params: Promise<{ id: string }>; readonly searchParams: Promise<Record<string, string | string[] | undefined>> })
{
    const [{ id }, search] = await Promise.all([params, searchParams]);

    const [detail, agents, apps, tabView] = await Promise.all([loadAgentDetail(id), loadAgentList(), loadAppCatalog(), loadAgentTab(id, paramsOf(search))]);

    if (detail !== undefined && isManagedDefinition(detail.agent))
    {
        return <ManagedAgentNotice />;
    }

    return <AgentDetailScreen key={id} id={id} detail={detail} agents={agents} apps={apps} tabView={tabView} />;
}
