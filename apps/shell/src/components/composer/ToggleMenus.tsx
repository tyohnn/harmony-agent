"use client";

import Link from "next/link";

import {
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
} from "@os-playground/ui/components/dropdown-menu";
import { Skeleton } from "@os-playground/ui/components/skeleton";
import { Switch } from "@os-playground/ui/components/switch";
import { Blocks, Search, Settings } from "@os-playground/ui/icons";

import { paths } from "@/lib/paths";
import { appGroups, type MenuRow, type Toggles, type ToggleRow } from "@/lib/toggles";

import type { TogglesHandle } from "./useToggles";

/**
 * 「+」 메뉴의 「앱 ▸」(2026-11-11). 클로드 코드의 「+ ▸ 커넥터」 화면을 따른다: 맨 위 둘러보기 · 관리, 구분선, 그 아래 앱마다 이름과 스위치.
 * 설치하는 단위가 앱 하나라 옛 「커넥터 ▸」 · 「스킬 ▸」 둘을 하나로 합쳤다. 켜진 앱의 줄 아래에 그 앱의 스킬이 들여 쓴 줄로 선다(`appGroups`).
 *
 * ⚠ 스위치를 눌러도 메뉴는 닫히지 않는다(`closeOnClick={false}`). 연결이 필요한 앱은 스위치 대신 「연결 필요」로 서고 누르면 앱 관리로 간다.
 * ⚠ 목록이 오기 전에는 같은 메뉴 안에 막대가 서서 메뉴의 폭과 높이가 크게 바뀌지 않는다.
 * ⚠ 앱을 켜면 그 앱의 스킬은 서버가 다시 그린 값이 올 때 선다(`saveToggleAction` 의 `refresh()`). 끄면 먼저 그린 목록에서 바로 사라진다.
 */
const PENDING_ROWS = 3;

function Row({ row, nested, onFlip }: {
    readonly row: MenuRow;
    readonly nested: boolean;
    readonly onFlip: (item: Pick<ToggleRow, "kind" | "id">, on: boolean) => void;
})
{
    if (row.state === "connect")
    {
        return (
            <DropdownMenuItem render={<Link href={paths.apps()} />} className={nested ? "pl-6" : undefined}>
                <span className="truncate">{row.name}</span>
                <span className="ml-auto pl-4 text-[length:var(--ui-text-xs)] text-muted-foreground">연결 필요</span>
            </DropdownMenuItem>
        );
    }

    return (
        <DropdownMenuItem closeOnClick={false} onClick={() => onFlip(row, row.state !== "on")} className={nested ? "pl-6" : undefined} data-slot={nested ? "toggle-skill" : "toggle-app"}>
            <span className="truncate">{row.name}</span>
            <Switch className="pointer-events-none ml-auto" checked={row.state === "on"} aria-label={row.name} />
        </DropdownMenuItem>
    );
}

function Rows({ toggles, onFlip }: {
    readonly toggles: Toggles | null | undefined;
    readonly onFlip: (item: Pick<ToggleRow, "kind" | "id">, on: boolean) => void;
})
{
    if (toggles === undefined)
    {
        return Array.from({ length: PENDING_ROWS }, (_, index) => (
            <DropdownMenuItem key={index} disabled data-slot="toggle-pending">
                <Skeleton className="h-4 flex-1" />
            </DropdownMenuItem>
        ));
    }

    if (toggles === null)
    {
        return <DropdownMenuItem disabled>목록을 불러오지 못했어요</DropdownMenuItem>;
    }

    const groups = appGroups(toggles);

    if (groups.length === 0)
    {
        return <DropdownMenuItem disabled>설치한 앱이 없어요</DropdownMenuItem>;
    }

    return groups.map((group) => (
        <DropdownMenuGroup key={group.app?.id ?? ""}>
            {group.app === null ? null : <Row row={group.app} nested={false} onFlip={onFlip} />}
            {group.skills.map((skill) => <Row key={skill.id} row={skill} nested={group.app !== null} onFlip={onFlip} />)}
        </DropdownMenuGroup>
    ));
}

export function ToggleSubmenus({ handle }: { readonly handle: TogglesHandle })
{
    const { toggles, flip } = handle;
    const onFlip = (item: Pick<ToggleRow, "kind" | "id">, on: boolean): void => flip({ kind: item.kind, id: item.id }, on);

    return (
        <DropdownMenuSub>
            <DropdownMenuSubTrigger>
                <Blocks aria-hidden />
                앱
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-64">
                <DropdownMenuItem render={<Link href={paths.apps("store")} />}>
                    <Search aria-hidden />
                    둘러보기
                </DropdownMenuItem>
                <DropdownMenuItem render={<Link href={paths.apps()} />}>
                    <Settings aria-hidden />
                    관리
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <Rows toggles={toggles} onFlip={onFlip} />
            </DropdownMenuSubContent>
        </DropdownMenuSub>
    );
}
