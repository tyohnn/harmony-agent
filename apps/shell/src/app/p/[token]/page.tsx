import { Suspense } from "react";
import type { Metadata } from "next";

import { PublicScreen, PublicScreenPending } from "./PublicScreen";

export const metadata: Metadata = { title: "공유한 화면", robots: { index: false, follow: false }, referrer: "no-referrer" };

/**
 * 공개 링크로 연 공유한 앱 화면(2026-11-10, 3b). 셸 밖이고 프록시를 지나지 않아 로그인 없이 열린다. 보기만 한다.
 *
 * ⚠ `params` 를 여기서 기다리지 않고 약속 그대로 넘긴다(`cacheComponents`). 머리는 `next.config.ts` 가 건다(`noindex` · `Referrer-Policy: no-referrer`).
 */
export default function PublicSharePage({ params }: { readonly params: Promise<{ token: string }> })
{
    return (
        <Suspense fallback={<PublicScreenPending />}>
            <PublicScreen params={params} />
        </Suspense>
    );
}
