"use client";

import { useState } from "react";
import { Schema } from "effect";
import { usePathname, useRouter } from "next/navigation";

import { CONNECTOR_GROUPS, CONNECTOR_TYPES, connectorCounts, type ConnectorFilter, type ConnectorGroupKey, type ConnectorTypeKey } from "@os-playground/apps";
import { Button } from "@os-playground/ui/components/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
    DropdownMenuTrigger,
} from "@os-playground/ui/components/dropdown-menu";
import { Filter } from "@os-playground/ui/icons";

import { paths } from "@/lib/paths";
import { read } from "@/lib/request";
import { StoreConnectorRow } from "@/lib/store";

import { CUSTOMIZE_VIEW, viewQuery, type ViewParams } from "./view";

const ALL = "all";

/** 걸린 필터를 한 줄로 말한다(버튼의 aria-label) */
const describe = (filter: ConnectorFilter): string =>
{
    const type = CONNECTOR_TYPES.find((each) => each.key === filter.type);
    const parts = [filter.tag, type === undefined || type.key === "all" ? undefined : type.label].filter((part): part is string => part !== undefined);

    return parts.join(", ");
};

/** 개수. 줄을 읽기 전에는 공간만 비운다 */
function Count({ value }: { readonly value: number | undefined })
{
    return value === undefined ? null : <span className="ml-auto pl-4 text-[length:var(--ui-text-xs)] text-muted-foreground tabular-nums">{value.toLocaleString("ko-KR")}</span>;
}

/**
 * 커넥터 탐색의 필터 버튼(실물 Claude 의 같은 메뉴). 맨 위 「모든 카테고리」, 그 아래 하위 메뉴 넷(주제 · 부서 · 산업 · 일상생활), 구분선, 「유형」 한 개 고르기다.
 * 고른 값은 주소(`?cgroup=` · `?ctag=` · `?ctype=`)에 둔다. 필터가 걸리면 버튼이 눌린 모양이 된다.
 *
 * ⚠ 개수는 커넥터 줄에서 센다(`connectorCounts`). 이 버튼은 탭 줄(프레임)에 서서 본문이 읽은 줄을 모르므로 메뉴를 처음 열 때 창구에서 줄을 한 번 읽는다.
 *    읽기 전 · 읽지 못했을 때는 개수만 비우고 메뉴는 그대로 쓴다.
 */
export function ConnectorFilterMenu({ params }: { readonly params: ViewParams })
{
    const router = useRouter();
    const pathname = usePathname();
    const [rows, setRows] = useState<ReadonlyArray<StoreConnectorRow> | undefined>(undefined);
    const filter: ConnectorFilter = params.connector ?? {};
    const active = filter.tag !== undefined || (filter.type !== undefined && filter.type !== "all");
    const counts = rows === undefined ? undefined : connectorCounts(rows.map((row) => row.connector), filter);

    const go = (next: ConnectorFilter): void =>
    {
        const { connector: _connector, ...rest } = params;
        const empty = next.tag === undefined && (next.type === undefined || next.type === "all");

        router.replace(`${pathname}${viewQuery(empty ? rest : { ...rest, connector: next }, CUSTOMIZE_VIEW)}`, { scroll: false });
    };
    const withType = (): { readonly type?: ConnectorTypeKey } => (filter.type === undefined ? {} : { type: filter.type });
    const withTag = (): { readonly group?: ConnectorGroupKey; readonly tag?: string } => (filter.group === undefined || filter.tag === undefined ? {} : { group: filter.group, tag: filter.tag });

    return (
        <DropdownMenu onOpenChange={(open) =>
        {
            if (open && rows === undefined)
            {
                void read(Schema.Array(StoreConnectorRow), paths.storeConnectorsApi()).then(setRows);
            }
        }}
        >
            <DropdownMenuTrigger render={<Button variant={active ? "secondary" : "ghost"} size="icon" aria-label={active ? `커넥터 필터: ${describe(filter)}` : "커넥터 필터"} />}><Filter aria-hidden /></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuRadioGroup value={filter.tag === undefined ? ALL : ""} onValueChange={() => go(withType())}>
                    <DropdownMenuRadioItem value={ALL}>모든 카테고리<Count value={counts?.all} /></DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
                {CONNECTOR_GROUPS.map((group) =>
                {
                    const tagCounts = counts?.tags(group.key);

                    return (
                        <DropdownMenuSub key={group.key}>
                            <DropdownMenuSubTrigger>{group.label}</DropdownMenuSubTrigger>
                            <DropdownMenuSubContent className="max-h-80 w-64 overflow-y-auto">
                                <DropdownMenuRadioGroup value={filter.group === group.key ? filter.tag ?? "" : ""} onValueChange={(tag) => go({ ...withType(), group: group.key, tag })}>
                                    {group.items.map((item) => <DropdownMenuRadioItem key={item} value={item}>{item}<Count value={tagCounts === undefined ? undefined : tagCounts.get(item) ?? 0} /></DropdownMenuRadioItem>)}
                                </DropdownMenuRadioGroup>
                            </DropdownMenuSubContent>
                        </DropdownMenuSub>
                    );
                })}
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                    <DropdownMenuLabel>유형</DropdownMenuLabel>
                    <DropdownMenuRadioGroup value={filter.type ?? "all"} onValueChange={(type) => go({ ...withTag(), type: CONNECTOR_TYPES.find((each) => each.key === type)?.key ?? "all" })}>
                        {CONNECTOR_TYPES.map((type) => <DropdownMenuRadioItem key={type.key} value={type.key}>{type.label}<Count value={counts?.types[type.key]} /></DropdownMenuRadioItem>)}
                    </DropdownMenuRadioGroup>
                </DropdownMenuGroup>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
