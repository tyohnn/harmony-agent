"use client";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { LayoutGrid } from "@os-playground/ui/icons";

/**
 * 스토어의 앱 탭. 심사를 지나 게시된 앱 묶음이 선다(7c-4). 게시된 앱이 없으면 빈 화면이다.
 */
export function StoreApps()
{
    return <EmptyState media={<LayoutGrid className="size-6" aria-hidden />} title="아직 게시된 앱이 없어요" description="개발자가 올린 앱이 심사를 지나면 여기에 서요." />;
}
