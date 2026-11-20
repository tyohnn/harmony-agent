import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";
import { paramsOf } from "@/lib/urlState";

import { AgentDetailPending, AgentDetailScreen } from "../_components/AgentDetailScreen";
import { loadAgentDetail, loadAgentList, loadAppCatalog } from "../_lib/loadAgents";
import { loadAgentTab } from "../_lib/loadTabs";

export const metadata: Metadata = { title: "에이전트" };

/**
 * ⚠ `params` · `searchParams` 는 기다리지 않고 넘긴다. `<Suspense>` 안의 서버 컴포넌트가 기다려 읽고 화면에 값으로 넘긴다(`.claude/rules/data-fetching.md`).
 * ⚠ 탭은 주소(`?tab=` · `?days=`)에 있고 세션 · 관찰 가능성은 그 탭을 열었을 때만 읽는다(`loadTabs.ts`).
 * ⚠ 하모니의 에이전트 정의는 없는 에이전트와 같다(2026-11-19, `loadAgentDetail`). 화면은 「없음」을 세운다.
 */
export default function Page({ params, searchParams }: { readonly params: Promise<{ id: string }>; readonly searchParams: Promise<Record<string, string | string[] | undefined>> })
{
    return <PageTransition><Suspense fallback={<AgentDetailPending />}><Detail params={params} searchParams={searchParams} /></Suspense></PageTransition>;
}

async function Detail({ params, searchParams }: { readonly params: Promise<{ id: string }>; readonly searchParams: Promise<Record<string, string | string[] | undefined>> })
{
    const [{ id }, search] = await Promise.all([params, searchParams]);

    const [detail, agents, apps, tabView] = await Promise.all([loadAgentDetail(id), loadAgentList(), loadAppCatalog(), loadAgentTab(id, paramsOf(search))]);

    return <AgentDetailScreen key={id} id={id} detail={detail} agents={agents} apps={apps} tabView={tabView} />;
}
