import { Suspense } from "react";
import type { Metadata } from "next";

import { ConnectorsView } from "@/components/customize/CustomizeViews";
import { CUSTOMIZE_VIEW, viewParamsOf } from "@/components/customize/view";
import { PageTransition } from "@/components/screen/PageTransition";
import { StoreCardsPending } from "@/app/(app)/apps/store/_components/StoreCardsPending";
import { loadConnectorsData } from "@/app/(app)/apps/_lib/loadConnectors";

export const metadata: Metadata = { title: "커넥터" };

/** ⚠ `searchParams` 는 기다리지 않고 넘긴다. `<Suspense>` 안의 서버 컴포넌트가 기다려 지금 보는 쪽(내 항목 · 스토어)만 읽고 화면에 값으로 넘긴다(`.claude/rules/data-fetching.md`) */
export default function ConnectorsPage({ searchParams }: { readonly searchParams: Promise<{ view?: string; q?: string; cgroup?: string; ctag?: string; ctype?: string }> })
{
    return <PageTransition><Suspense fallback={<StoreCardsPending label="커넥터" />}><Connectors searchParams={searchParams} /></Suspense></PageTransition>;
}

async function Connectors({ searchParams }: { readonly searchParams: Promise<{ view?: string; q?: string; cgroup?: string; ctag?: string; ctype?: string }> })
{
    const { view } = viewParamsOf(await searchParams, CUSTOMIZE_VIEW);

    return <ConnectorsView searchParams={searchParams} data={await loadConnectorsData(view)} />;
}
