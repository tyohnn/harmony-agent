import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { paths } from "@/lib/paths";

import { EnvironmentDetailPending } from "../../_components/EnvironmentDetail";

export const metadata: Metadata = { title: "환경" };

/** 옛 고치기 주소. 환경은 상세에서 그 자리에서 고치므로 상세로 보낸다(옛 링크가 그대로 열린다) */
async function ToDetail({ params }: { readonly params: Promise<{ id: string }> }): Promise<never>
{
    redirect(paths.environment((await params).id));
}

export default function Page({ params }: { readonly params: Promise<{ id: string }> })
{
    return <Suspense fallback={<EnvironmentDetailPending />}><ToDetail params={params} /></Suspense>;
}
