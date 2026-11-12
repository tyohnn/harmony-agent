import { Suspense } from "react";
import type { Metadata } from "next";

import { TemplatesView } from "@/components/customize/CustomizeViews";
import { PageTransition } from "@/components/screen/PageTransition";
import { TemplatesListPending } from "@/app/(app)/teams/templates/_components/TemplatesList";

export const metadata: Metadata = { title: "템플릿" };

/** ⚠ `searchParams` 는 기다리지 않고 넘긴다. 화면이 `use()` 로 읽어 정적 껍데기가 막히지 않는다 */
export default function TemplatesPage({ searchParams }: { readonly searchParams: Promise<{ view?: string; q?: string }> })
{
    return <PageTransition><Suspense fallback={<TemplatesListPending />}><TemplatesView searchParams={searchParams} /></Suspense></PageTransition>;
}
