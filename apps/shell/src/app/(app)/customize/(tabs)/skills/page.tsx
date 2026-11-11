import { Suspense } from "react";
import type { Metadata } from "next";

import { SkillsView } from "@/components/customize/CustomizeViews";
import { CustomizeTabs } from "@/components/customize/CustomizeTabs";
import { PageTransition } from "@/components/screen/PageTransition";
import { ScreenPending } from "@/components/screen/ScreenFrame";

export const metadata: Metadata = { title: "스킬" };

/**
 * 「내 항목 / 스토어」가 선다(커넥터 · 앱과 같다). 내 항목은 만든 스킬과 설치한 앱에 든 스킬이고, 스토어는 게시된 앱에 든 스킬이다.
 * ⚠ `searchParams` 는 기다리지 않고 넘긴다. 화면이 `use()` 로 읽어 정적 껍데기가 막히지 않는다
 */
export default function SkillsPage({ searchParams }: { readonly searchParams: Promise<{ view?: string; q?: string }> })
{
    return <PageTransition><Suspense fallback={<ScreenPending title="사용자 지정"><CustomizeTabs /></ScreenPending>}><SkillsView searchParams={searchParams} /></Suspense></PageTransition>;
}
