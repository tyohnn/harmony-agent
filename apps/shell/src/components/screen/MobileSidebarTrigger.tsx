"use client";

import { SidebarTrigger } from "@os-playground/ui/components/sidebar";

/**
 * 좁은 화면(768px 아래)에서만 서는 사이드바 여닫기 단추(2026-11-11). 넓은 화면에서는 사이드바가 늘 서 있어 접기 단추를 두지 않지만,
 * 좁은 화면의 사이드바는 시트라서 이 단추가 아니면 열 길이 없다. 화면의 머리(제목 · 이동 경로 · 채널 이름) 맨 앞에 둔다.
 */
export function MobileSidebarTrigger()
{
    return <SidebarTrigger className="-ml-1 shrink-0 text-muted-foreground md:hidden" aria-label="메뉴 열기" />;
}
