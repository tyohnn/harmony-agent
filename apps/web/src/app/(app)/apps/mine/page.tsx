import { Suspense } from "react";
import type { Metadata } from "next";

import { viewParamsOf } from "@/components/customize/view";
import { PageTransition } from "@/components/screen/PageTransition";

import { MyAppsPending, MyAppsScreen } from "../_components/MyAppsScreen";
import { loadMyAppsData } from "../_lib/loadAppsPage";

export const metadata: Metadata = { title: "내 앱" };

type Search = Promise<{ q?: string; kind?: string }>;

/**
 * 「내 앱」 모두 보기(2026-11-17). 설치한 것을 형편(확인이 필요해요 · 켜짐 · 꺼짐)마다 묶고, 심사 대기와 「내 연결」을 함께 보인다.
 * ⚠ `searchParams` 는 기다리지 않고 넘긴다. `<Suspense>` 안의 서버 컴포넌트가 기다려 읽는다(`.claude/rules/data-fetching.md`).
 */
export default function Page({ searchParams }: { readonly searchParams: Search })
{
    return <PageTransition><Suspense fallback={<MyAppsPending />}><MyApps searchParams={searchParams} /></Suspense></PageTransition>;
}

async function MyApps({ searchParams }: { readonly searchParams: Search })
{
    const params = viewParamsOf(await searchParams);

    return <MyAppsScreen data={await loadMyAppsData()} params={params} />;
}
