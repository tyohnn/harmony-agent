import { Suspense } from "react";
import type { Metadata } from "next";

import { AppsView } from "@/components/customize/CustomizeViews";
import { viewParamsOf } from "@/components/customize/view";
import { PageTransition } from "@/components/screen/PageTransition";
import { ScreenPending } from "@/components/screen/ScreenFrame";

import { loadAppsData } from "./_lib/loadApps";

export const metadata: Metadata = { title: "앱" };

/** ⚠ `searchParams` 는 기다리지 않고 넘긴다. `<Suspense>` 안의 서버 컴포넌트가 기다려 지금 보는 쪽(내 항목 · 스토어)만 읽고 화면에 값으로 넘긴다(`.claude/rules/data-fetching.md`) */
export default function AppsPage({ searchParams }: { readonly searchParams: Promise<{ view?: string; q?: string }> })
{
    return <PageTransition><Suspense fallback={<ScreenPending title="앱" />}><Apps searchParams={searchParams} /></Suspense></PageTransition>;
}

async function Apps({ searchParams }: { readonly searchParams: Promise<{ view?: string; q?: string }> })
{
    const { view } = viewParamsOf(await searchParams, "store");

    return <AppsView searchParams={searchParams} data={await loadAppsData(view)} />;
}
