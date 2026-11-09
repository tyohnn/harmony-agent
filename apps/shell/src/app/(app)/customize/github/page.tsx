import { Suspense } from "react";
import type { Metadata } from "next";

import { GithubScreen } from "@/components/github/GithubScreen";
import { PageTransition } from "@/components/screen/PageTransition";
import { ScreenPending } from "@/components/screen/ScreenFrame";

export const metadata: Metadata = { title: "깃허브" };

/** ⚠ `searchParams` 는 기다리지 않고 넘긴다. 화면이 `use()` 로 읽어 정적 껍데기가 막히지 않는다 */
export default function GithubPage({ searchParams }: { readonly searchParams: Promise<{ result?: string }> })
{
    return <PageTransition><Suspense fallback={<ScreenPending title="깃허브" />}><GithubScreen searchParams={searchParams} /></Suspense></PageTransition>;
}
