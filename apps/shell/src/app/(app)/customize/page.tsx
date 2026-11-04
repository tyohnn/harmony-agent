import type { Metadata } from "next";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { SidebarTrigger } from "@os-playground/ui/components/sidebar";

export const metadata: Metadata = { title: "사용자 지정" };

/** 실물 앱의 사이드바에 있는 자리. 이 창에서는 아직 비어 있다 */
export default function Page()
{
    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="flex h-12 shrink-0 items-center gap-2 px-3">
                <SidebarTrigger className="-ml-1 text-muted-foreground" aria-label="메뉴 열고 닫기" />
                <span className="font-medium">사용자 지정</span>
            </div>
            <EmptyState className="flex-1" title="아직 고를 것이 없어요" description="스킬 · 플러그인 · 커넥터를 고르는 자리예요. 앱(App SDK)이 서는 7단계에서 채워요." />
        </div>
    );
}
