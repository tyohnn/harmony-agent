"use client";

import type { ReactNode } from "react";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@os-playground/ui/components/collapsible";
import { PendingText } from "@os-playground/blocks/pending";
import { SidebarGroupLabel, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@os-playground/ui/components/sidebar";
import { ChevronDown } from "@os-playground/ui/icons";

/**
 * 사이드바의 접히는 그룹 하나(즐겨찾기 · 채널 · 다이렉트 메시지 · 고정됨 · 최근 항목). 이름을 누르면 접고 편다.
 *
 * ⚠ 패키지의 목록은 그 이름으로 읽히는 목록이다(`aria-label`). 이름 옆의 버튼(`action`, 채널의 「+」)은 접는 버튼 밖에 둔다.
 *    버튼 안에 버튼을 넣으면 브라우저가 바깥 버튼을 닫아 버린다.
 * ⚠ 접는 부분은 `div`(`SidebarGroupLabel`)라 `nativeButton={false}` 를 준다. 빼면 Base UI 가 버튼이 아니라고 콘솔에 오류를 낸다.
 */
export function NavSection({ label, action, children }: { readonly label: string; readonly action?: ReactNode; readonly children: ReactNode })
{
    return (
        <Collapsible defaultOpen className="mt-3">
            <div className="flex items-center">
                <CollapsibleTrigger nativeButton={false} render={<SidebarGroupLabel className="group/nav min-w-0 flex-1 cursor-pointer gap-1" />}>
                    {label}
                    <ChevronDown className="size-3 -rotate-90 transition-transform group-data-[panel-open]/nav:rotate-0 motion-reduce:transition-none" aria-hidden />
                </CollapsibleTrigger>
                {action}
            </div>
            <CollapsibleContent>
                <SidebarMenu aria-label={label}>{children}</SidebarMenu>
            </CollapsibleContent>
        </Collapsible>
    );
}

/**
 * 사이드바 목록이 오기 전의 줄. 같은 버튼(`SidebarMenuButton`)이 얼굴 영역과 이름 영역만 막대로 서서, 값이 와도 줄 높이가 같다.
 *
 * ⚠ 줄 수는 모른다. 그룹마다 두 줄을 세워 그룹 이름이 서로 붙어 보이지 않게만 한다. 값이 오면 그 수만큼 늘거나 준다.
 * ⚠ 가짜 줄은 누를 것이 아니다. 버튼이 아닌 `div` 로 그리고 읽는 사람에게 숨긴다.
 */
const PENDING_LENGTHS = [7, 5] as const;

export function NavPendingRows()
{
    return (
        <>
            {PENDING_LENGTHS.map((length) => (
                <SidebarMenuItem key={length} aria-hidden>
                    <SidebarMenuButton render={<div />} className="pointer-events-none">
                        <span data-slot="skeleton" className="cn-skeleton size-4 shrink-0 animate-pulse rounded-sm" />
                        <PendingText length={length} />
                    </SidebarMenuButton>
                </SidebarMenuItem>
            ))}
        </>
    );
}
