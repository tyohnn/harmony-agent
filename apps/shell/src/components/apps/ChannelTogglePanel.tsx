"use client";

import { useEffect, useOptimistic, useState, useTransition } from "react";
import Link from "next/link";

import { Skeleton } from "@os-playground/ui/components/skeleton";
import { Switch } from "@os-playground/ui/components/switch";

import { saveChannelToggleAction } from "@/app/(app)/_lib/toggleActions";
import { ErrorText } from "@/components/screen/ErrorText";
import { paths } from "@/lib/paths";
import { menuRows, withToggle, type ChannelToggles, type MenuRow, type ToggleKind } from "@/lib/toggles";
import { readChannelToggles } from "@/lib/togglesApi";

/**
 * 채널의 켜기 설정(2026-11-11, 세 층 가운데 켜기). 팀 설정과 프로젝트 채널의 「연결」 창이 끼운다. 줄은 DM 의 「+」 메뉴와 같다(이름 · 스위치 · 「연결 필요」).
 *
 * ⚠ 채널 하나에 설정 하나이고, 채널의 목적을 고칠 수 있는 사람만 바꾼다. 바꿀 수 없는 사람에게는 스위치가 읽기 전용으로 선다(`menuRows` 의 `locked`).
 * ⚠ 스위치는 Server Action 이고(2026-11-12) 답을 기다리지 않고 먼저 그린다(`useOptimistic`). 창구가 받지 않으면 저절로 되돌아간다.
 * ⚠ 목록은 창을 연 뒤에 읽는다. 서버가 그린 화면에 없는 값이라 받은 답으로 이 상태를 맞춘다.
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
    const [shown, show] = useOptimistic(view, (current, change: { readonly item: { readonly kind: ToggleKind; readonly id: string }; readonly on: boolean }) =>
        (current === undefined || current === null ? current : withToggle(current, change.item, change.on)));
    const [, startTransition] = useTransition();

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

        startTransition(async () =>
        {
            show({ item, on });

            const saved = await saveChannelToggleAction(kind, id, item, on);

            if (saved.ok)
            {
                setView((current) => (current === undefined || current === null ? current : withToggle(current, item, on)));
            }
        });
    };

    return (
        <section aria-labelledby="channel-toggles-title" data-slot="channel-toggles" className="flex flex-col gap-2">
            <h3 id="channel-toggles-title" className="text-[length:var(--ui-text-sm)] font-medium">커넥터와 스킬</h3>
            {shown === undefined
                ? Array.from({ length: PENDING_ROWS }, (_, index) => <Skeleton key={index} className="h-9 w-full" />)
                : shown === null
                    ? <ErrorText size="sm">목록을 불러오지 못했어요.</ErrorText>
                    : shown.apps.length + shown.skills.length === 0
                        ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">조직에 설치한 커넥터나 스킬이 없어요.</p>
                        : (
                            <>
                                {shown.editable ? null : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">채널의 멤버만 바꿀 수 있어요.</p>}
                                <Rows label="커넥터" rows={menuRows(shown.apps, shown.editable)} onFlip={flip} />
                                <Rows label="스킬" rows={menuRows(shown.skills, shown.editable)} onFlip={flip} />
                            </>
                        )}
        </section>
    );
}
