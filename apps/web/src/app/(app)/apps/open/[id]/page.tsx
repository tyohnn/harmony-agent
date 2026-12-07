import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { PageTransition } from "@/components/screen/PageTransition";
import { paths } from "@/lib/paths";

import { OpenScreen, OpenScreenPending } from "../../_components/OpenScreen";
import { loadOpenTarget } from "../../_lib/loadApps";

export const metadata: Metadata = { title: "앱 열기" };

/** `<Suspense>` 안의 서버 컴포넌트가 주소의 값을 기다려 목적지를 읽는다. 설치하지 않은 앱이면 설치한 뒤 돌아올 길(`?then=open`)을 달아 스토어로 보낸다 */
export default function Page({ params, searchParams }: { readonly params: Promise<{ id: string }>; readonly searchParams: Promise<{ prompt?: string }> })
{
    return <PageTransition><Suspense fallback={<OpenScreenPending />}><Open params={params} searchParams={searchParams} /></Suspense></PageTransition>;
}

async function Open({ params, searchParams }: { readonly params: Promise<{ id: string }>; readonly searchParams: Promise<{ prompt?: string }> })
{
    const [{ id }, { prompt }] = await Promise.all([params, searchParams]);
    const target = await loadOpenTarget(id, prompt);

    if (target?.kind === "store")
    {
        redirect(`${paths.app(target.slug)}?then=open`);
    }

    return <OpenScreen target={target} />;
}
