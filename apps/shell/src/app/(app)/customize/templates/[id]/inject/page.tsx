import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { InjectWizard, InjectWizardPending } from "../../../../teams/templates/_components/InjectWizard";
import { loadInjectContext, loadTemplateDetail } from "../../../../teams/templates/_lib/loadTemplates";

export const metadata: Metadata = { title: "템플릿 넣기" };

/** ⚠ `params` 는 기다리지 않고 넘긴다. `<Suspense>` 안의 서버 컴포넌트가 기다려 읽고 화면에 값으로 넘긴다(`.claude/rules/data-fetching.md`) */
export default function InjectPage({ params }: { readonly params: Promise<{ id: string }> })
{
    return <PageTransition><Suspense fallback={<InjectWizardPending />}><Inject params={params} /></Suspense></PageTransition>;
}

async function Inject({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = await params;
    const [detail, context] = await Promise.all([loadTemplateDetail(id), loadInjectContext(id)]);

    return <InjectWizard detail={detail} context={context} />;
}
