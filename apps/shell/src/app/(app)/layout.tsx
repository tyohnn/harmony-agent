import { Suspense } from "react";

import { AppShell } from "./_components/AppShell";
import { Gate } from "./_components/Gate";
import { loadMe, loadShell } from "./_lib/loadShell";

/**
 * 셸을 쓰는 화면 전부의 레이아웃.
 *
 * ⚠ 로그인한 사람만 들어온다(12단계). 관문(`Gate`)은 쿠키를 기다리므로 `<Suspense>` 안에 두고, 셸은 정적 껍데기로 먼저 선다.
 * ⚠ **셸의 값(들어온 사람 · 배지의 수 · 사이드바 목록)은 서버가 읽어 문서와 함께 흘려보낸다.** 약속을 기다리지 않고 셸에 넘기면, 셸의 조각마다
 *    `<Suspense>` 안에서 `use()` 로 읽는다. 정적 껍데기에는 같은 위치의 기다리는 얼굴이 구워지고, 첫 문서가 오는 도중에 값이 채워진다.
 *    브라우저가 자바스크립트를 받은 뒤에야 창구를 호출하던 때보다 한 번 덜 오간다. 레이아웃은 화면을 옮겨도 다시 그리지 않으므로, 바뀌었다는 신호(`/api/changes`)가 올 때 셸이 `router.refresh()` 로 이 읽기를 다시 하게 한다(`ShellLive`).
 */
export default function AppLayout({ children }: { readonly children: React.ReactNode })
{
    return (
        <>
            <Suspense fallback={null}><Gate /></Suspense>
            <AppShell me={loadMe()} shell={loadShell()}>{children}</AppShell>
        </>
    );
}
