import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";
import { paths } from "@/lib/paths";

import { AppDetailPending } from "../../_components/detail/AppDetail";
import { InstalledAppDetail } from "../../_components/InstalledAppDetail";
import { loadInstalledApp } from "../../_lib/loadInstalled";

export const metadata: Metadata = { title: "앱" };

/** 설치한 앱 하나(2026-11-17). ⚠ `params` 는 `<Suspense>` 안의 서버 컴포넌트가 기다려 앱 · 조직 연결 · 내 연결을 함께 읽는다(`.claude/rules/data-fetching.md`) */
export default function Page({ params }: { readonly params: Promise<{ id: string }> })
{
    return <PageTransition><Suspense fallback={<AppDetailPending back={{ label: "내 앱", href: paths.myApps() }} />}><Installed params={params} /></Suspense></PageTransition>;
}

async function Installed({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = await params;

    return <InstalledAppDetail page={await loadInstalledApp(id)} />;
}
