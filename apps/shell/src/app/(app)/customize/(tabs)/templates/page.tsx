import { Suspense } from "react";
import type { Metadata } from "next";

import { TemplatesView } from "@/components/customize/CustomizeViews";
import { CUSTOMIZE_VIEW, viewParamsOf } from "@/components/customize/view";
import { PageTransition } from "@/components/screen/PageTransition";
import { TemplatesListPending } from "@/app/(app)/teams/templates/_components/TemplatesList";
import { loadTemplateList } from "@/app/(app)/teams/templates/_lib/loadTemplates";

export const metadata: Metadata = { title: "템플릿" };

/** ⚠ `searchParams` 는 기다리지 않고 넘긴다. `<Suspense>` 안의 서버 컴포넌트가 기다려 「내 항목」일 때만 목록을 읽고 화면에 값으로 넘긴다(`.claude/rules/data-fetching.md`) */
export default function TemplatesPage({ searchParams }: { readonly searchParams: Promise<{ view?: string; q?: string }> })
{
    return <PageTransition><Suspense fallback={<TemplatesListPending />}><Templates searchParams={searchParams} /></Suspense></PageTransition>;
}

async function Templates({ searchParams }: { readonly searchParams: Promise<{ view?: string; q?: string }> })
{
    const { view } = viewParamsOf(await searchParams, CUSTOMIZE_VIEW);

    return <TemplatesView searchParams={searchParams} templates={view === "mine" ? await loadTemplateList() : undefined} />;
}
