import { Suspense } from "react";
import type { Metadata } from "next";

import { SkillsView } from "@/components/customize/CustomizeViews";
import { CUSTOMIZE_VIEW, viewParamsOf } from "@/components/customize/view";
import { PageTransition } from "@/components/screen/PageTransition";
import { SkillsScreenPending } from "@/app/(app)/skills/_components/SkillsScreen";
import { loadSkillsData } from "@/app/(app)/skills/_lib/loadSkills";

export const metadata: Metadata = { title: "스킬" };

type Search = Promise<{ view?: string; q?: string; sort?: string; section?: string; category?: string }>;

/**
 * 「내 항목 / 스토어」가 선다(커넥터 · 앱과 같다). 내 항목은 만든 스킬과 설치한 앱에 든 스킬이고, 스토어는 게시된 앱에 든 스킬이다.
 * ⚠ `searchParams` 는 기다리지 않고 넘긴다. `<Suspense>` 안의 서버 컴포넌트가 기다려 지금 보는 쪽만 읽고 화면에 값으로 넘긴다(`.claude/rules/data-fetching.md`)
 */
export default function SkillsPage({ searchParams }: { readonly searchParams: Search })
{
    return <PageTransition><Suspense fallback={<SkillsScreenPending />}><Skills searchParams={searchParams} /></Suspense></PageTransition>;
}

async function Skills({ searchParams }: { readonly searchParams: Search })
{
    const { view } = viewParamsOf(await searchParams, CUSTOMIZE_VIEW);

    return <SkillsView searchParams={searchParams} data={await loadSkillsData(view)} />;
}
