import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { SharedScreen, SharedScreenPending } from "../_components/SharedScreen";
import { loadShared } from "../_lib/loadShared";

export const metadata: Metadata = { title: "공유한 화면" };

/**
 * 공유한 앱 화면 하나(2026-11-10, 3a). 같은 조직의 사람이 보기만 한다.
 *
 * ⚠ `params` 를 여기서 기다리지 않고 약속 그대로 넘긴다(`cacheComponents`). 공유한 화면은 `<Suspense>` 안의 `SharedLoader` 가 읽고, 기다리는 얼굴은 같은 화면의 `SharedScreenPending` 이다.
 */
export default function SharedPage({ params }: { readonly params: Promise<{ id: string }> })
{
    return (
        <PageTransition>
            <Suspense fallback={<SharedScreenPending />}>
                <SharedLoader params={params} />
            </Suspense>
        </PageTransition>
    );
}

async function SharedLoader({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = await params;

    return <SharedScreen opened={await loadShared(id)} />;
}
