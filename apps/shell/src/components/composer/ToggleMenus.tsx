"use client";

import Link from "next/link";

import {
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
} from "@os-playground/ui/components/dropdown-menu";
import { Skeleton } from "@os-playground/ui/components/skeleton";
import { Switch } from "@os-playground/ui/components/switch";
import { Search, Settings, SlidersHorizontal, Sparkles } from "@os-playground/ui/icons";

import { paths } from "@/lib/paths";
import { menuRows, type ToggleRow } from "@/lib/toggles";

import type { TogglesHandle } from "./useToggles";

/**
 * 「+」 메뉴의 「커넥터 ▸」 · 「스킬 ▸」(2026-11-11). 클로드 코드의 「+ ▸ 커넥터」 화면을 따른다: 맨 위 둘러보기 · 관리, 구분선, 그 아래 줄마다 이름과 스위치.
 *
 * ⚠ 스위치를 눌러도 메뉴는 닫히지 않는다(`closeOnClick={false}`). 연결이 필요한 앱은 스위치 대신 「연결 필요」로 서고 누르면 커넥터 관리로 간다.
 * ⚠ 목록이 오기 전에는 같은 메뉴 안에 막대가 서서 메뉴의 폭과 높이가 크게 바뀌지 않는다.
 */
const PENDING_ROWS = 3;

function Rows({ rows, empty, onFlip }: {
    readonly rows: ReadonlyArray<ToggleRow> | null | undefined;
    readonly empty: string;
    readonly onFlip: (item: Pick<ToggleRow, "kind" | "id">, on: boolean) => void;
})
{
    if (rows === undefined)
    {
        return Array.from({ length: PENDING_ROWS }, (_, index) => (
            <DropdownMenuItem key={index} disabled data-slot="toggle-pending">
                <Skeleton className="h-4 flex-1" />
            </DropdownMenuItem>
        ));
    }

    if (rows === null)
    {
        return <DropdownMenuItem disabled>목록을 불러오지 못했어요</DropdownMenuItem>;
    }

    if (rows.length === 0)
    {
        return <DropdownMenuItem disabled>{empty}</DropdownMenuItem>;
    }

    return menuRows(rows).map((row) => (row.state === "connect"
        ? (
            <DropdownMenuItem key={row.id} render={<Link href={paths.connectors("mine")} />}>
                <span className="truncate">{row.name}</span>
                <span className="ml-auto pl-4 text-[length:var(--ui-text-xs)] text-muted-foreground">연결 필요</span>
            </DropdownMenuItem>
        )
        : (
            <DropdownMenuItem key={row.id} closeOnClick={false} onClick={() => onFlip(row, row.state !== "on")}>
                <span className="truncate">{row.name}</span>
                <Switch className="pointer-events-none ml-auto" checked={row.state === "on"} aria-label={row.name} />
            </DropdownMenuItem>
        )));
}

export function ToggleSubmenus({ handle }: { readonly handle: TogglesHandle })
{
    const { toggles, flip } = handle;
    const onFlip = (item: Pick<ToggleRow, "kind" | "id">, on: boolean): void => flip({ kind: item.kind, id: item.id }, on);

    return (
        <>
            <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                    <SlidersHorizontal aria-hidden />
                    커넥터
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-64">
                    <DropdownMenuItem render={<Link href={paths.connectors()} />}>
                        <Search aria-hidden />
                        커넥터 둘러보기
                    </DropdownMenuItem>
                    <DropdownMenuItem render={<Link href={paths.connectors("mine")} />}>
                        <Settings aria-hidden />
                        커넥터 관리
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <Rows rows={toggles === undefined || toggles === null ? toggles : toggles.apps} empty="설치한 커넥터가 없어요" onFlip={onFlip} />
                </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                    <Sparkles aria-hidden />
                    스킬
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-64">
                    <DropdownMenuItem render={<Link href={paths.skills()} />}>
                        <Search aria-hidden />
                        스킬 둘러보기
                    </DropdownMenuItem>
                    <DropdownMenuItem render={<Link href={paths.skills("mine")} />}>
                        <Settings aria-hidden />
                        스킬 관리
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <Rows rows={toggles === undefined || toggles === null ? toggles : toggles.skills} empty="설치한 스킬이 없어요" onFlip={onFlip} />
                </DropdownMenuSubContent>
            </DropdownMenuSub>
        </>
    );
}
