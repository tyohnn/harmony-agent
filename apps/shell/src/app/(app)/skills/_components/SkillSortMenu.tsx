"use client";

import { usePathname, useRouter } from "next/navigation";

import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { ArrowUpDown } from "@os-playground/ui/icons";

import { CUSTOMIZE_VIEW, viewQuery, type ViewParams } from "@/components/customize/view";

import { STORE_SORTS, type StoreSort } from "./storeSkills";

/** 탐색의 정렬 버튼. 아이콘만 서므로 이름은 `aria-label` 이 읽는다. 선택한 값은 주소의 `?sort=` 가 들고 있고 설치 많은 순은 처음 값이라 적지 않는다 */
export function SkillSortMenu({ params }: { readonly params: ViewParams })
{
    const router = useRouter();
    const pathname = usePathname();
    const value: StoreSort = params.sort ?? "installs";
    const onValueChange = (next: StoreSort): void =>
    {
        const { sort: _sort, ...rest } = params;

        router.replace(`${pathname}${viewQuery(next === "installs" ? rest : { ...rest, sort: next }, CUSTOMIZE_VIEW)}`, { scroll: false });
    };

    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm"aria-label="정렬" />}><ArrowUpDown aria-hidden /></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
                <DropdownMenuGroup>
                    <DropdownMenuLabel>정렬 기준</DropdownMenuLabel>
                    <DropdownMenuRadioGroup value={value} onValueChange={(next) => onValueChange(next as StoreSort)}>
                        {STORE_SORTS.map((sort) => <DropdownMenuRadioItem key={sort.value} value={sort.value}>{sort.label}</DropdownMenuRadioItem>)}
                    </DropdownMenuRadioGroup>
                </DropdownMenuGroup>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
