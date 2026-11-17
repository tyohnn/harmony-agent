import { Suspense } from "react";
import type { Metadata } from "next";

import { viewParamsOf } from "@/components/customize/view";
import { PendingFlatRows } from "@/components/screen/Pending";
import { PageTransition } from "@/components/screen/PageTransition";
import { ScreenFrame } from "@/components/screen/ScreenFrame";

import { AppsMenu, AppsToolbar } from "./_components/AppsToolbar";
import { AppsView } from "./_components/AppsView";
import { loadAppsData } from "./_lib/loadAppsPage";

export const metadata: Metadata = { title: "앱" };

type Search = Promise<{ view?: string; q?: string; kind?: string; sort?: string; section?: string; category?: string }>;

/**
 * 「앱」(2026-11-16, 2026-11-17 에 실물 Claude 의 플러그인 화면으로 다시 짰다). 첫 화면은 「내 앱」 넷과 「많이 쓰는 앱」이고, `?view=store` 는 갈래 칩이 선 스토어다.
 * ⚠ `searchParams` 는 기다리지 않고 넘긴다. `<Suspense>` 안의 서버 컴포넌트가 기다려 지금 보는 쪽 · 갈래만 읽고 화면에 값으로 넘긴다(`.claude/rules/data-fetching.md`).
 * ⚠ 기다리는 얼굴도 같은 위 줄(`AppsToolbar`)을 세운다. 갈래를 바꾸는 동안 검색칸이 사라지지 않는다.
 */
export default function AppsPage({ searchParams }: { readonly searchParams: Search })
{
    return (
        <PageTransition>
            <Suspense fallback={<ScreenFrame title="앱" actions={<AppsMenu />} toolbar={<AppsToolbar />} width="content" sticky><ul aria-busy className="flex flex-col"><PendingFlatRows /></ul></ScreenFrame>}>
                <Apps searchParams={searchParams} />
            </Suspense>
        </PageTransition>
    );
}

async function Apps({ searchParams }: { readonly searchParams: Search })
{
    const params = viewParamsOf(await searchParams);

    return <AppsView data={await loadAppsData(params)} params={params} />;
}
