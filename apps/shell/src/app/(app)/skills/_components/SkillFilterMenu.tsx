"use client";

import { usePathname, useRouter } from "next/navigation";

import { STORE_CATEGORIES } from "@os-playground/apps";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Filter } from "@os-playground/ui/icons";

import { CUSTOMIZE_VIEW, viewQuery, type ViewParams } from "@/components/customize/view";

const ALL = "";

/** 탐색의 카테고리 필터 단추. 선택하면 단추가 눌린 모양이 되고 주소의 `?category=` 가 값을 든다. 목록이 길어 메뉴 안에서 스크롤한다 */
export function SkillFilterMenu({ params }: { readonly params: ViewParams })
{
    const router = useRouter();
    const pathname = usePathname();
    const onValueChange = (next: string): void =>
    {
        const { category: _category, ...rest } = params;

        router.replace(`${pathname}${viewQuery(next === ALL ? rest : { ...rest, category: next }, CUSTOMIZE_VIEW)}`, { scroll: false });
    };

    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant={params.category === undefined ? "ghost" : "secondary"} size="icon-sm"aria-label={params.category === undefined ? "카테고리 필터" : `카테고리 필터: ${params.category}`} />}><Filter aria-hidden /></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-80 overflow-y-auto">
                <DropdownMenuGroup>
                    <DropdownMenuLabel>카테고리</DropdownMenuLabel>
                    <DropdownMenuRadioGroup value={params.category ?? ALL} onValueChange={onValueChange}>
                        <DropdownMenuRadioItem value={ALL}>모든 카테고리</DropdownMenuRadioItem>
                        {STORE_CATEGORIES.map((category) => <DropdownMenuRadioItem key={category} value={category}>{category}</DropdownMenuRadioItem>)}
                    </DropdownMenuRadioGroup>
                </DropdownMenuGroup>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
