import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";
import { marketTarget } from "@/lib/hireTarget";

import { SharedHireForm, SharedHireFormPending } from "../../shared/_components/SharedHireForm";
import { loadEnvironmentList, loadMarketAgent } from "../../_lib/loadAgents";

export const metadata: Metadata = { title: "에이전트 고용하기" };

/**
 * 마켓플레이스의 에이전트 고용하기(2026-11-23). 주소의 번호는 마켓 게시본이다. 다른 조직이 올린 것도 운영이 올린 것도 같은 화면이고, 고용하면 사본 없이 그 버전을 가리킨다.
 * 화면은 조직 공유의 고용 화면(`SharedHireForm`)을 함께 쓴다.
 *
 * ⚠ 심사를 통과하지 않았거나 내린 게시본은 올린 사람에게만 서고(고용하기는 꺼진다) 나머지에게는 창구가 404 라 화면은 「없음」을 세운다.
 */
export default function Page({ params }: { readonly params: Promise<{ id: string }> })
{
    return <PageTransition><Suspense fallback={<SharedHireFormPending />}><Hire params={params} /></Suspense></PageTransition>;
}

async function Hire({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = await params;
    const [market, environments] = await Promise.all([loadMarketAgent(id), loadEnvironmentList()]);

    return <SharedHireForm key={id} shared={marketTarget(market)} kind="market" environments={environments} />;
}
