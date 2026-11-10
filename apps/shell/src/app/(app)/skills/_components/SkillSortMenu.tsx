"use client";

import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { ArrowUpDown } from "@os-playground/ui/icons";

import { STORE_SORTS, type StoreSort } from "./storeSkills";

/** 탐색의 정렬 단추. 아이콘만 서므로 이름은 `aria-label` 이 읽는다. 고른 값은 주소의 `?sort=` 가 들고 있다 */
export function SkillSortMenu({ value, onValueChange }: { readonly value: StoreSort; readonly onValueChange: (value: StoreSort) => void })
{
    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="정렬" />}><ArrowUpDown aria-hidden /></DropdownMenuTrigger>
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
