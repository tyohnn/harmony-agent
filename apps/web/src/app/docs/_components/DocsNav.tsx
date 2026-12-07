"use client";

import { usePathname } from "next/navigation";

import { DocsNavList } from "./DocsNavList";

/** 지금 주소를 읽어 차례의 그 페이지를 강조한다. 레이아웃이 `<Suspense>` 안에 두고 기다리는 동안은 강조 없는 차례가 선다 */
export function DocsNav({ onNavigate }: { readonly onNavigate?: () => void })
{
    return <DocsNavList active={usePathname()} onNavigate={onNavigate} />;
}
