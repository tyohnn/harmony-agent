import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { SessionScreen, SessionScreenPending } from "../_components/SessionScreen";
import { loadSession } from "../_lib/loadSession";

export const metadata: Metadata = { title: "세션" };

/**
 * 세션 하나의 화면.
 *
 * ⚠ `params` 를 여기서 기다리지 않고 약속 그대로 넘긴다. 기다리면 라우트 전체가 요청 시점으로 밀린다(`cacheComponents`).
 *    세션 요약 · 사이드 패널 · 입력칸의 값은 `<Suspense>` 안의 `SessionLoader` 가 읽고, 기다리는 얼굴은 같은 화면의 `SessionScreenPending` 이다.
 */
export default function SessionPage({ params }: { readonly params: Promise<{ id: string }> })
{
    return (
        <PageTransition>
            <Suspense fallback={<SessionScreenPending />}>
                <SessionLoader params={params} />
            </Suspense>
        </PageTransition>
    );
}

async function SessionLoader({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = await params;

    return <SessionScreen page={await loadSession(id)} />;
}
