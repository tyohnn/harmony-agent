import { Suspense } from "react";
import type { Metadata } from "next";

import { SharedList } from "@/components/apps/SharedList";
import { WIDGET_LABELS } from "@/components/apps/labels";
import { PageTransition } from "@/components/screen/PageTransition";
import { ScreenFrame } from "@/components/screen/ScreenFrame";

import { loadShares } from "../_lib/loadShares";

export const metadata: Metadata = { title: "공유한 화면" };

/** 조직의 공유한 화면 목록(2026-11-10, 5단계). 드라이브 겹의 「공유한 화면」이 여기로 온다. 목록은 서버가 읽고, 오는 동안에는 막대 줄이 선 같은 화면이 기다린다 */
export default function Page()
{
    return (
        <PageTransition>
            <ScreenFrame title={WIDGET_LABELS.sharedList.title}>
                <Suspense fallback={<SharedList view={null} />}>
                    <Shares />
                </Suspense>
            </ScreenFrame>
        </PageTransition>
    );
}

async function Shares()
{
    return <SharedList view={await loadShares()} />;
}
