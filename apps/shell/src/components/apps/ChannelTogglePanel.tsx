"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { Skeleton } from "@os-playground/ui/components/skeleton";
import { Switch } from "@os-playground/ui/components/switch";

import { ErrorText } from "@/components/screen/ErrorText";
import { paths } from "@/lib/paths";
import { menuRows, withToggle, type ChannelToggles, type MenuRow, type ToggleKind } from "@/lib/toggles";
import { readChannelToggles, saveChannelToggle } from "@/lib/togglesApi";

/**
 * 채널의 켜기 설정(2026-11-11, 세 층 가운데 켜기). 팀 설정과 프로젝트 채널의 「연결」 창이 끼운다. 줄은 DM 의 「+」 메뉴와 같다(이름 · 스위치 · 「연결 필요」).
 *
 * ⚠ 채널 하나에 설정 하나이고, 채널의 목적을 고칠 수 있는 사람만 바꾼다. 바꿀 수 없는 사람에게는 스위치가 읽기 전용으로 선다(`menuRows` 의 `locked`).
 * ⚠ 스위치는 창구의 답을 기다리지 않고 먼저 바꾸고, 창구가 받지 않으면 되돌린다.
 */
const PENDING_ROWS = 3;

function Rows({ label, rows, onFlip }: { readonly label: string; readonly rows: ReadonlyArray<MenuRow>; readonly onFlip: (row: MenuRow) => void })
{
    if (rows.length === 0)
    {
        return null;
    }

    return (
        <ul aria-label={label} className="flex flex-col">
            {rows.map((row) => (
                <li key={row.id} className="flex min-h-9 items-center gap-3">
                    <span className="truncate">{row.name}</span>
                    {row.state === "connect"
                        ? <Link href={paths.connectors()} className="ml-auto text-[length:var(--ui-text-xs)] text-muted-foreground hover:underline">연결 필요</Link>
                        : <Switch className="ml-auto" checked={row.state === "on"} disabled={row.locked} aria-label={row.name} onCheckedChange={() => onFlip(row)} />}
                </li>
            ))}
        </ul>
    );
}

export function ChannelTogglePanel({ kind, id }: { readonly kind: "team" | "project"; readonly id: string })
{
    const [view, setView] = useState<ChannelToggles | null | undefined>(undefined);

    useEffect(() =>
    {
        let cancelled = false;

        void readChannelToggles(kind, id).then((found) =>
        {
            if (!cancelled)
            {
                setView(found ?? null);
            }
        });

        return () =>
        {
            cancelled = true;
        };
    }, [kind, id]);

    const flip = (row: MenuRow): void =>
    {
        const item: { readonly kind: ToggleKind; readonly id: string } = { kind: row.kind, id: row.id };
        const on = row.state !== "on";

        setView((current) => (current === undefined || current === null ? current : withToggle(current, item, on)));
        void saveChannelToggle(kind, id, item, on).then((saved) =>
        {
            if (!saved)
            {
                setView((current) => (current === undefined || current === null ? current : withToggle(current, item, !on)));
            }
        });
    };

    return (
        <section aria-labelledby="channel-toggles-title" data-slot="channel-toggles" className="flex flex-col gap-2">
            <h3 id="channel-toggles-title" className="text-[length:var(--ui-text-sm)] font-medium">커넥터와 스킬</h3>
            {view === undefined
                ? Array.from({ length: PENDING_ROWS }, (_, index) => <Skeleton key={index} className="h-9 w-full" />)
                : view === null
                    ? <ErrorText size="sm">목록을 불러오지 못했어요.</ErrorText>
                    : view.apps.length + view.skills.length === 0
                        ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">조직에 설치한 커넥터나 스킬이 없어요.</p>
                        : (
                            <>
                                {view.editable ? null : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">채널의 멤버만 바꿀 수 있어요.</p>}
                                <Rows label="커넥터" rows={menuRows(view.apps, view.editable)} onFlip={flip} />
                                <Rows label="스킬" rows={menuRows(view.skills, view.editable)} onFlip={flip} />
                            </>
                        )}
        </section>
    );
}
