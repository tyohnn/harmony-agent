import { Suspense, type ReactNode } from "react";

import { PageTransition } from "@/components/screen/PageTransition";
import { ScreenBody } from "@/components/screen/ScreenFrame";

import { AppHeader, AppHeaderPending } from "./_components/AppHeader";
import { loadAppDetail } from "./_lib/loadAppDetail";

/**
 * 앱 하나의 상세(`/apps/<번호>`, 2026-11-17). 설치한 앱 · 스토어 앱 · 커넥터 · 조직 앱 · 스토어의 독립 스킬이 모두 이 주소 하나이고, 무엇인지는 서버가 번호로 찾는다(`loadAppDetail`).
 * 머리(로고 · 이름 · 「추가」 / 「✓ 추가됨」)와 탭 줄(개요 · 권한 · 파일)은 이 레이아웃이 그려 탭과 파일을 옮겨도 다시 서지 않고, 탭의 본문은 아래 페이지들이 그린다.
 *
 * ⚠ `params` 는 `<Suspense>` 안의 서버 컴포넌트가 기다린다(`.claude/rules/next-react.md`).
 * ⚠ 화면 전환(`PageTransition`)을 레이아웃에 둔다. 이 레이아웃이 곧 화면의 프레임이라 다른 화면에서 들어올 때만 움직이고 탭을 옮길 때는 움직이지 않는다.
 */
export default function Layout({ params, children }: { readonly params: Promise<{ id: string }>; readonly children: ReactNode })
{
    return (
        <PageTransition>
            <ScreenBody width="content">
                <Suspense fallback={<AppHeaderPending />}><Header params={params} /></Suspense>
                {children}
            </ScreenBody>
        </PageTransition>
    );
}

async function Header({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = await params;

    return <AppHeader detail={await loadAppDetail(id)} />;
}
