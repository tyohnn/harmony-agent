"use client";

import type { ReactNode } from "react";

import { SidebarTrigger } from "@os-playground/ui/components/sidebar";

/**
 * 루트 메뉴(에이전트 · 팀 · 앱 · 드라이브) 아래 화면의 틀. 머리 줄(사이드바 여닫기 · 화면 이름)과, 가운데로 모은 본문의 제목 · 단추.
 * 에이전트 목록 화면과 같은 모양이다.
 *
 * ⚠ `fill` 이면 본문을 가운데로 모으지 않고 여백 없이 판을 다 쓴다(드라이브처럼 칸이 둘로 나뉘는 화면). 본문은 머리 줄 밑의 선에서 시작한다.
 */
export function ScreenFrame({ title, actions, fill = false, children }: {
    readonly title: string;
    readonly actions?: ReactNode;
    readonly fill?: boolean;
    readonly children: ReactNode;
})
{
    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="flex h-12 shrink-0 items-center gap-2 px-3">
                <SidebarTrigger className="-ml-1 text-muted-foreground" aria-label="메뉴 열고 닫기" />
                <span className="font-medium">{title}</span>
            </div>
            {fill
                ? <div className="flex min-h-0 flex-1 flex-col border-t border-border">{actions === undefined ? null : <div className="flex items-center gap-2 px-6 py-2">{actions}</div>}{children}</div>
                : (
                    <div className="min-h-0 flex-1 overflow-y-auto">
                        <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-8">
                            <div className="flex items-center gap-3">
                                <h1 className="text-[length:var(--ui-text-xl)] font-semibold">{title}</h1>
                                {actions === undefined ? null : <div className="ml-auto flex items-center gap-2">{actions}</div>}
                            </div>
                            {children}
                        </div>
                    </div>
                )}
        </div>
    );
}
