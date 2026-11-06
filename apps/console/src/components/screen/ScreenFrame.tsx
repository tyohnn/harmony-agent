"use client";

import type { ReactNode } from "react";

import { PageHeader } from "@os-playground/blocks/page-header";
import { SidebarTrigger } from "@os-playground/ui/components/sidebar";

/**
 * 콘솔 화면의 틀. 머리 줄(사이드바 여닫기 · 화면 이름)과, 가운데로 모은 본문의 머리(`PageHeader`: 제목 · 단추).
 */
export function ScreenFrame({ title, actions, children }: { readonly title: string; readonly actions?: ReactNode; readonly children: ReactNode })
{
    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="flex h-12 shrink-0 items-center gap-2 px-3">
                <SidebarTrigger className="-ml-1 text-muted-foreground" aria-label="메뉴 열고 닫기" />
                <span className="font-medium">{title}</span>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
                <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-8">
                    <PageHeader title={title} actions={actions} />
                    {children}
                </div>
            </div>
        </div>
    );
}
