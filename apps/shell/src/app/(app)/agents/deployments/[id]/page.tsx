import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { DeploymentDetail, DeploymentDetailPending } from "../_components/DeploymentDetail";
import { loadAppEventChoices, loadComputerView, loadDeploymentDetail, loadEnvironmentList, loadInstanceMemory } from "../../_lib/loadAgents";

export const metadata: Metadata = { title: "배포" };

/** ⚠ `params` 는 기다리지 않고 넘긴다. `<Suspense>` 안의 서버 컴포넌트가 기다려 읽고 화면에 값으로 넘긴다(`.claude/rules/data-fetching.md`) */
export default function Page({ params }: { readonly params: Promise<{ id: string }> })
{
    return <PageTransition><Suspense fallback={<DeploymentDetailPending />}><Detail params={params} /></Suspense></PageTransition>;
}

async function Detail({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = await params;

    const [detail, computer, environments, appEvents, memory] = await Promise.all([loadDeploymentDetail(id), loadComputerView(id), loadEnvironmentList(), loadAppEventChoices(id), loadInstanceMemory(id)]);

    return <DeploymentDetail key={id} id={id} detail={detail} computer={computer} environments={environments} appEvents={appEvents} memory={memory} />;
}
