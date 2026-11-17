"use client";

import type { ReactNode } from "react";

import { MobileSidebarTrigger } from "./MobileSidebarTrigger";

/**
 * 헤더가 제 모양으로 서는 상세 화면의 프레임(커넥터 상세). `ScreenFrame` 은 제목 줄(`PageHeader`)을 정해 두고 서므로, 큰 로고와 두 칸 레이아웃이 필요한 화면은
 * 이 프레임으로 본문 칸만 받는다. 스크롤 · 가운데 모으기 · 사이드바 버튼은 `ScreenFrame` 과 같다.
 *
 * ⚠ 기다리는 얼굴(`ConnectorDetailPending`)도 이 프레임을 쓴다. 두 얼굴의 바깥 상자가 같아야 값이 와도 밀리지 않는다.
 */
export function DetailFrame({ children, busy = false }: { readonly children: ReactNode; readonly busy?: boolean })
{
    return (
        <div className="flex h-full min-h-0 flex-col" aria-busy={busy ? true : undefined}>
            <div className="min-h-0 flex-1 overflow-y-auto">
                <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-6 py-8"><MobileSidebarTrigger />{children}</div>
            </div>
        </div>
    );
}
