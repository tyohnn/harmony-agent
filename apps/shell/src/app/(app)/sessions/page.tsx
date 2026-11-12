import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { NewSession, NewSessionPending } from "./_components/NewSession";
import { loadName } from "./_lib/loadName";
import { loadNewSession } from "./_lib/loadNewSession";

export const metadata: Metadata = { title: "다이렉트 메시지" };

type SearchParams = Promise<Record<string, string | ReadonlyArray<string> | undefined>>;

/**
 * 받는 이에게 첫 메시지를 보낼 화면.
 *
 * ⚠ `searchParams`(`?instance=`)를 여기서 기다리지 않고 약속 그대로 넘긴다. 기다리면 라우트 전체가 요청 시점으로 밀린다(`cacheComponents`).
 *    값은 `<Suspense>` 안의 `NewSessionLoader` 가 읽고, 기다리는 얼굴은 같은 화면의 `NewSessionPending` 이다.
 */
export default function SessionsPage({ searchParams }: { readonly searchParams: SearchParams })
{
    return (
        <PageTransition>
            <Suspense fallback={<NewSessionPending />}>
                <NewSessionLoader searchParams={searchParams} />
            </Suspense>
        </PageTransition>
    );
}

async function NewSessionLoader({ searchParams }: { readonly searchParams: SearchParams })
{
    const { instance } = await searchParams;
    const asked = typeof instance === "string" ? instance : null;

    return <NewSession name={loadName()} data={await loadNewSession(asked)} />;
}
