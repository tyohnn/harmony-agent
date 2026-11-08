import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { DeploymentDetail, DeploymentDetailPending } from "../_components/DeploymentDetail";

export const metadata: Metadata = { title: "배포" };

/** ⚠ `params` 는 기다리지 않고 넘긴다. 화면이 `use()` 로 읽어 정적 껍데기가 막히지 않는다 */
export default function Page({ params }: { readonly params: Promise<{ id: string }> })
{
    return <PageTransition><Suspense fallback={<DeploymentDetailPending />}><DeploymentDetail params={params} /></Suspense></PageTransition>;
}
