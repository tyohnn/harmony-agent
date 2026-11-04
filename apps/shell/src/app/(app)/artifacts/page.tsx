import type { Metadata } from "next";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { SidebarTrigger } from "@os-playground/ui/components/sidebar";

export const metadata: Metadata = { title: "아티팩트" };

/** 실물 앱의 사이드바에 있는 자리. 이 창에서는 아직 비어 있다 */
export default function Page()
{
    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="flex h-12 shrink-0 items-center gap-2 px-3">
                <SidebarTrigger className="-ml-1 text-muted-foreground" aria-label="메뉴 열고 닫기" />
                <span className="font-medium">아티팩트</span>
            </div>
            <EmptyState className="flex-1" title="아직 아티팩트가 없어요" description="이 창에서 게시한 아티팩트가 여기에 모여요." />
        </div>
    );
}
