import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { OrgAppScreen, OrgAppScreenPending } from "../../_components/OrgAppScreen";
import { loadOrgApp } from "../../_lib/loadOrgApp";

export const metadata: Metadata = { title: "앱" };

/** 조직 앱 하나(2026-11-16). ⚠ `params` 는 기다리지 않고 넘긴다. `<Suspense>` 안의 서버 컴포넌트가 기다려 앱 · 스킬 · 커넥터를 함께 읽는다(`.claude/rules/data-fetching.md`) */
export default function Page({ params }: { readonly params: Promise<{ id: string }> })
{
    return <PageTransition><Suspense fallback={<OrgAppScreenPending />}><OrgApp params={params} /></Suspense></PageTransition>;
}

async function OrgApp({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = await params;

    return <OrgAppScreen page={await loadOrgApp(id)} />;
}
