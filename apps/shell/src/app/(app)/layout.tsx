import { Suspense } from "react";

import { AppShell } from "./_components/AppShell";
import { Gate } from "./_components/Gate";

/**
 * 셸을 쓰는 화면 전부의 레이아웃.
 *
 * ⚠ 로그인한 사람만 들어온다(12단계). 관문(`Gate`)은 쿠키를 기다리므로 `<Suspense>` 안에 두고, 셸은 정적 껍데기로 먼저 선다.
 */
export default function AppLayout({ children }: { readonly children: React.ReactNode })
{
    return (
        <>
            <Suspense fallback={null}><Gate /></Suspense>
            <AppShell>{children}</AppShell>
        </>
    );
}
