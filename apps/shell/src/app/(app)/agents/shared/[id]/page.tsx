import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";
import { sharedTarget } from "@/lib/hireTarget";

import { SharedHireForm, SharedHireFormPending } from "../_components/SharedHireForm";
import { loadEnvironmentList, loadSharedAgent } from "../../_lib/loadAgents";

export const metadata: Metadata = { title: "에이전트 고용하기" };

/**
 * 조직에 공유된 에이전트 고용하기(2026-11-23). 주소의 번호는 정의가 아니라 게시본이다. 공유된 에이전트와 내 환경은 서버가 함께 읽어 넘긴다.
 *
 * ⚠ 다른 조직의 것 · 거둔 것은 창구가 404 라 화면은 「없음」을 세운다. `params` 는 `<Suspense>` 안의 서버 컴포넌트가 기다린다.
 */
export default function Page({ params }: { readonly params: Promise<{ id: string }> })
{
    return <PageTransition><Suspense fallback={<SharedHireFormPending />}><Hire params={params} /></Suspense></PageTransition>;
}

async function Hire({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = await params;
    const [shared, environments] = await Promise.all([loadSharedAgent(id), loadEnvironmentList()]);

    return <SharedHireForm key={id} shared={sharedTarget(shared)} kind="shared" environments={environments} />;
}
