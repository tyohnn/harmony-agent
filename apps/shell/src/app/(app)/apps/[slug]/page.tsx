import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { StoreAppDetail } from "../store/_components/StoreAppDetail";
import { StoreDetailPending } from "../store/_components/StoreCardsPending";
import { loadStoreApp } from "../_lib/loadApps";

export const metadata: Metadata = { title: "앱" };

/** `<Suspense>` 안의 서버 컴포넌트가 주소의 값을 기다려 앱과 연결 · 스킬 사용 현황(`?from=skills`)을 함께 읽는다(`.claude/rules/data-fetching.md`) */
export default function Page({ params, searchParams }: { readonly params: Promise<{ slug: string }>; readonly searchParams: Promise<{ from?: string }> })
{
    return <PageTransition><Suspense fallback={<StoreDetailPending />}><StoreApp params={params} searchParams={searchParams} /></Suspense></PageTransition>;
}

async function StoreApp({ params, searchParams }: { readonly params: Promise<{ slug: string }>; readonly searchParams: Promise<{ from?: string }> })
{
    const [{ slug }, { from }] = await Promise.all([params, searchParams]);

    return <StoreAppDetail page={await loadStoreApp(slug, from === "skills")} />;
}
