import { Suspense } from "react";
import type { Metadata } from "next";

import { ManagedAgentNotice } from "@/components/agents/ManagedAgentNotice";
import { PageTransition } from "@/components/screen/PageTransition";
import { isManagedDefinition } from "@/lib/managedAgent";

import { DeployForm, DeployFormPending } from "../../_components/DeployForm";
import { loadAgentDetail, loadAgentList, loadEnvironmentList } from "../../_lib/loadAgents";

export const metadata: Metadata = { title: "에이전트 배포하기" };

/**
 * 에이전트 배포하기. 주소의 에이전트 · 선택할 에이전트 · 환경은 서버가 함께 읽어 넘긴다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ `params` 는 `<Suspense>` 안의 서버 컴포넌트가 기다린다. 화면에 `key` 로 번호를 달아 다른 에이전트로 옮기면 양식이 새로 선다.
 * ⚠ 하모니의 에이전트 정의로는 배포하지 않아 빈 화면이다(2026-11-19, 창구도 409).
 */
export default function Page({ params }: { readonly params: Promise<{ id: string }> })
{
    return <PageTransition><Suspense fallback={<DeployFormPending />}><Deploy params={params} /></Suspense></PageTransition>;
}

async function Deploy({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = await params;
    const [initial, agents, environments] = await Promise.all([loadAgentDetail(id), loadAgentList(), loadEnvironmentList()]);

    if (initial !== undefined && isManagedDefinition(initial.agent))
    {
        return <ManagedAgentNotice />;
    }

    return <DeployForm key={id} initial={initial} agents={agents} environments={environments} />;
}
