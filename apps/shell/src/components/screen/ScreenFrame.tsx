"use client";

import type { ReactNode } from "react";

import { PageHeader } from "@os-playground/blocks/page-header";
import { SidebarTrigger } from "@os-playground/ui/components/sidebar";

/**
 * 루트 메뉴(에이전트 · 팀 · 앱 · 드라이브) 아래 화면의 틀. 머리 줄(사이드바 여닫기 · 화면 이름)과 본문.
 *
 * ⚠ 두 모양이다. `ScreenFrame` 은 본문을 가운데로 모으고 머리를 `PageHeader`(제목 · 단추)로 세운다.
 *    `FillScreenFrame` 은 본문을 모으지 않고 여백 없이 판을 다 쓴다(드라이브처럼 칸이 둘로 나뉘는 화면). 본문은 머리 줄 밑의 선에서 시작한다.
 */
function TopBar({ title }: { readonly title: string })
{
    return (
        <div className="flex h-12 shrink-0 items-center gap-2 px-3">
            <SidebarTrigger className="-ml-1 text-muted-foreground" aria-label="메뉴 열고 닫기" />
            <span className="font-medium">{title}</span>
        </div>
    );
}

export function ScreenFrame({ title, actions, children }: { readonly title: string; readonly actions?: ReactNode; readonly children: ReactNode })
{
    return (
        <div className="flex h-full min-h-0 flex-col">
            <TopBar title={title} />
            <div className="min-h-0 flex-1 overflow-y-auto">
                <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-8">
                    <PageHeader title={title} actions={actions} />
                    {children}
                </div>
            </div>
        </div>
    );
}

export function FillScreenFrame({ title, actions, children }: { readonly title: string; readonly actions?: ReactNode; readonly children: ReactNode })
{
    return (
        <div className="flex h-full min-h-0 flex-col">
            <TopBar title={title} />
            <div className="flex min-h-0 flex-1 flex-col border-t border-border">
                {actions === undefined ? null : <div className="flex items-center gap-2 px-6 py-2">{actions}</div>}
                {children}
            </div>
        </div>
    );
}
