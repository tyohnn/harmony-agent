import { Suspense } from "react";
import type { Metadata } from "next";

import { ManagedAgentNotice } from "@/components/agents/ManagedAgentNotice";
import { PageTransition } from "@/components/screen/PageTransition";
import { paramsOf } from "@/lib/urlState";

import { DeploymentDetail, DeploymentDetailPending } from "../_components/DeploymentDetail";
import { loadComputerView, loadDeploymentDetail, loadEnvironmentList, loadInstanceMemory } from "../../_lib/loadAgents";
import { loadDeploymentTab } from "../../_lib/loadTabs";

export const metadata: Metadata = { title: "배포된 에이전트" };

/**
 * ⚠ `params` · `searchParams` 는 기다리지 않고 넘긴다. `<Suspense>` 안의 서버 컴포넌트가 기다려 읽고 화면에 값으로 넘긴다(`.claude/rules/data-fetching.md`).
 * ⚠ 하모니의 내부 줄(agent_instance)은 배포된 에이전트로 보이지 않아 빈 화면이다(2026-11-19). 창구가 `managed` 를 싣는다.
 * ⚠ 탭은 주소(`?tab=`)에 있고 도구 권한은 그 탭을 열었을 때만 읽는다(`loadTabs.ts`).
 */
export default function Page({ params, searchParams }: { readonly params: Promise<{ id: string }>; readonly searchParams: Promise<Record<string, string | string[] | undefined>> })
{
    return <PageTransition><Suspense fallback={<DeploymentDetailPending />}><Detail params={params} searchParams={searchParams} /></Suspense></PageTransition>;
}

async function Detail({ params, searchParams }: { readonly params: Promise<{ id: string }>; readonly searchParams: Promise<Record<string, string | string[] | undefined>> })
{
    const [{ id }, search] = await Promise.all([params, searchParams]);

    const [detail, computer, environments, memory, tabView] = await Promise.all([
        loadDeploymentDetail(id),
        loadComputerView(id),
        loadEnvironmentList(),
        loadInstanceMemory(id),
        loadDeploymentTab(id, paramsOf(search)),
    ]);

    if (detail?.managed === true)
    {
        return <ManagedAgentNotice />;
    }

    return <DeploymentDetail key={id} id={id} detail={detail} computer={computer} environments={environments} memory={memory} tabView={tabView} />;
}
