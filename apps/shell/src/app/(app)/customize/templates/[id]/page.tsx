import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { TemplateDetailPending, TemplateDetailScreen } from "../../../teams/templates/_components/TemplateDetailScreen";
import { loadTemplateDetail } from "../../../teams/templates/_lib/loadTemplates";

export const metadata: Metadata = { title: "템플릿" };

/** ⚠ `params` 는 기다리지 않고 넘긴다. `<Suspense>` 안의 서버 컴포넌트가 기다려 읽고 화면에 값으로 넘긴다(`.claude/rules/data-fetching.md`) */
export default function TemplatePage({ params }: { readonly params: Promise<{ id: string }> })
{
    return <PageTransition><Suspense fallback={<TemplateDetailPending />}><Detail params={params} /></Suspense></PageTransition>;
}

async function Detail({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = await params;

    return <TemplateDetailScreen detail={await loadTemplateDetail(id)} />;
}
