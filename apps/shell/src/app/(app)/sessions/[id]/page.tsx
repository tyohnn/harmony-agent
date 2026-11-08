import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { SessionScreen, SessionScreenPending } from "../_components/SessionScreen";

export const metadata: Metadata = { title: "세션" };

/**
 * 세션 하나의 화면.
 *
 * ⚠ `params` 를 여기서 기다리지 않고 약속 그대로 넘긴다. 기다리면 라우트 전체가 요청 시점으로 밀린다(`cacheComponents`).
 */
export default function SessionPage({ params }: { readonly params: Promise<{ id: string }> })
{
    return (
        <PageTransition>
            <Suspense fallback={<SessionScreenPending />}>
                <SessionScreen params={params} />
            </Suspense>
        </PageTransition>
    );
}
