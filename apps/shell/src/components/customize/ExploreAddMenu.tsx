"use client";

import { usePathname, useRouter } from "next/navigation";

import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { ChevronDown, Plus, Search } from "@os-playground/ui/icons";

import { CUSTOMIZE_VIEW, viewQuery, type ViewParams } from "./view";

/**
 * 커넥터 · 팀 템플릿 위 줄 오른쪽 끝의 「+ 추가」 메뉴. 스킬의 같은 버튼과 같은 위치 · 같은 모양이다.
 * 올리거나 만드는 방법이 따로 없는 탭은 「탐색에서 …찾기」 하나만 두고, 누르면 탐색 보기로 바꾼다.
 *
 * ⚠ 스킬의 「스킬 업로드」 · 「스킬 만들기」처럼 이 탭에서 직접 만드는 방법은 아직 없다. 템플릿은 팀 설정에서 만들고, 커넥터는 탐색에서 설치한다.
 */
export function ExploreAddMenu({ params, what }: { readonly params: ViewParams; /** 탐색에서 찾을 것(「커넥터」 · 「템플릿」) */ readonly what: string })
{
    const router = useRouter();
    const pathname = usePathname();

    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}><Plus data-icon="inline-start" aria-hidden />추가<ChevronDown data-icon="inline-end" aria-hidden /></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => router.replace(`${pathname}${viewQuery({ ...params, view: "store" }, CUSTOMIZE_VIEW)}`, { scroll: false })}><Search aria-hidden />{`탐색에서 ${what} 찾기`}</DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
