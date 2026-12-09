import { Suspense } from "react";
import type { Metadata } from "next";

import { GithubScreen } from "@/components/github/GithubScreen";
import { PageTransition } from "@/components/screen/PageTransition";

import { loadGithub } from "./_lib/loadGithub";

export const metadata: Metadata = { title: "깃허브" };

/** ⚠ `searchParams` 는 기다리지 않고 넘긴다. `<Suspense>` 안의 서버 컴포넌트가 기다려 설치 상태와 저장소를 읽고, 오는 동안에는 같은 화면이 기다린다 */
export default function GithubPage({ searchParams }: { readonly searchParams: Promise<{ result?: string }> })
{
    return <PageTransition><Suspense fallback={<GithubScreen view={null} />}><Github searchParams={searchParams} /></Suspense></PageTransition>;
}

async function Github({ searchParams }: { readonly searchParams: Promise<{ result?: string }> })
{
    const { result } = await searchParams;

    return <GithubScreen view={await loadGithub()} result={result} />;
}
