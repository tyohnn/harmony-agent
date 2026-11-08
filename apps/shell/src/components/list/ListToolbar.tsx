"use client";

import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@os-playground/ui/components/input-group";
import { ChevronDown, Search, X } from "@os-playground/ui/icons";

import { PERIODS, type ActivityFilter, type Period, ACTIVITY_OPTIONS } from "./filters";

/**
 * 목록 위의 조건 줄. 왼쪽에 검색칸(이름 또는 정확한 번호), 오른쪽으로 「라벨 값 ▾」 꼴 알약이 늘어선다. 라벨은 흐리고 값은 밝다.
 *
 * ⚠ 알약은 값을 하나만 고른다(`FilterBar` 블록의 다중 선택과 다르다). Console 의 목록이 이 모양이라 따로 둔다.
 */
export interface PillChoice<V extends string>
{
    readonly value: V;
    readonly label: string;
}

export function FilterPill<V extends string>({ label, value, choices, onChange }: {
    readonly label: string;
    readonly value: V;
    readonly choices: ReadonlyArray<PillChoice<V>>;
    readonly onChange: (value: V) => void;
})
{
    const current = choices.find((choice) => choice.value === value)?.label ?? "";

    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button type="button" variant="outline" size="sm" aria-label={`${label} ${current}`} />}>
                <span className="text-muted-foreground">{label}</span>
                <span className="text-foreground">{current}</span>
                <ChevronDown data-icon="inline-end" className="opacity-50" aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-40">
                <DropdownMenuRadioGroup value={value} onValueChange={(next) => { const found = choices.find((choice) => choice.value === next); if (found !== undefined) { onChange(found.value); } }}>
                    {choices.map((choice) => <DropdownMenuRadioItem key={choice.value} value={choice.value}>{choice.label}</DropdownMenuRadioItem>)}
                </DropdownMenuRadioGroup>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

/** 기간 알약. 「전체 기간」이 기본이다 */
export function PeriodPill({ value, onChange }: { readonly value: Period; readonly onChange: (value: Period) => void })
{
    return <FilterPill label="기간" value={value} choices={PERIODS} onChange={onChange} />;
}

/** 상태 알약. 기본인 「활성」은 보관한 것을 가린다 */
export function ActivityPill({ value, onChange }: { readonly value: ActivityFilter; readonly onChange: (value: ActivityFilter) => void })
{
    return <FilterPill label="상태" value={value} choices={ACTIVITY_OPTIONS} onChange={onChange} />;
}

export function ListToolbar({ search, onSearch, searchLabel = "이름 또는 정확한 번호로 찾기", children }: {
    readonly search: string;
    readonly onSearch: (value: string) => void;
    readonly searchLabel?: string;
    /** 알약들 */
    readonly children?: React.ReactNode;
})
{
    return (
        <div role="search" className="flex flex-wrap items-center gap-2">
            <InputGroup className="w-72">
                <InputGroupAddon align="inline-start"><Search aria-hidden /></InputGroupAddon>
                <InputGroupInput placeholder={searchLabel} aria-label={searchLabel} value={search} onChange={(event) => onSearch(event.target.value)} />
                {search === ""
                    ? null
                    : (
                        <InputGroupAddon align="inline-end">
                            <InputGroupButton size="icon-xs" aria-label="검색어 지우기" onClick={() => onSearch("")}><X aria-hidden /></InputGroupButton>
                        </InputGroupAddon>
                    )}
            </InputGroup>
            {children}
        </div>
    );
}
