import { Suspense } from "react";
import type { Metadata } from "next";

import { ConnectorsView } from "@/components/customize/CustomizeViews";
import { CustomizeTabs } from "@/components/customize/CustomizeTabs";
import { PageTransition } from "@/components/screen/PageTransition";
import { ScreenPending } from "@/components/screen/ScreenFrame";

export const metadata: Metadata = { title: "커넥터" };

/** ⚠ `searchParams` 는 기다리지 않고 넘긴다. 화면이 `use()` 로 읽어 정적 껍데기가 막히지 않는다 */
export default function ConnectorsPage({ searchParams }: { readonly searchParams: Promise<{ view?: string; q?: string }> })
{
    return <PageTransition><Suspense fallback={<ScreenPending title="사용자 지정"><CustomizeTabs /></ScreenPending>}><ConnectorsView searchParams={searchParams} /></Suspense></PageTransition>;
}
