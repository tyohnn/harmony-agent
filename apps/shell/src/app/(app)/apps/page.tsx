import { Suspense } from "react";
import type { Metadata } from "next";

import { AppsView } from "@/components/customize/CustomizeViews";
import { PageTransition } from "@/components/screen/PageTransition";
import { ScreenPending } from "@/components/screen/ScreenFrame";

export const metadata: Metadata = { title: "앱" };

/** ⚠ `searchParams` 는 기다리지 않고 넘긴다. 화면이 `use()` 로 읽어 정적 껍데기가 막히지 않는다 */
export default function AppsPage({ searchParams }: { readonly searchParams: Promise<{ view?: string; q?: string }> })
{
    return <PageTransition><Suspense fallback={<ScreenPending title="설치한 앱" />}><AppsView searchParams={searchParams} /></Suspense></PageTransition>;
}
