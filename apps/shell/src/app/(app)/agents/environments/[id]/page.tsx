import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { EnvironmentDetail, EnvironmentDetailPending } from "../_components/EnvironmentDetail";

export const metadata: Metadata = { title: "환경" };

export default function Page({ params }: { readonly params: Promise<{ id: string }> })
{
    return <PageTransition><Suspense fallback={<EnvironmentDetailPending />}><EnvironmentDetail params={params} /></Suspense></PageTransition>;
}
