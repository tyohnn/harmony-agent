"use client";

import { startTransition, useOptimistic, useState } from "react";
import Link from "next/link";

import { Switch } from "@os-playground/ui/components/switch";

import { ErrorText } from "@/components/screen/ErrorText";
import { paths } from "@/lib/paths";
import { menuRows, withToggle, type ChannelToggles, type MenuRow, type ToggleKind } from "@/lib/toggles";
import { saveChannelToggleAction } from "@/app/(app)/_lib/toggleActions";

/**
 * 채널의 켜기 설정(2026-11-11, 세 층 가운데 켜기). 팀 설정과 프로젝트 화면의 「앱」 탭이 끼운다. 줄은 이름 · 스위치 · 「연결 필요」다.
 *
 * ⚠ 채널 하나에 설정 하나이고, 채널의 목적을 고칠 수 있는 사람만 바꾼다. 바꿀 수 없는 사람에게는 스위치가 읽기 전용으로 선다(`menuRows` 의 `locked`).
 * ⚠ 켜짐은 창 · 탭을 연 주소를 보고 서버가 읽어 넘긴다(`(app)/_lib/loadChannelDialogs.ts` · `projects/_lib/loadProjectTab.ts`). 스위치는 Server Action 이고(`toggleActions.ts`) 답을 기다리지 않고
 *    먼저 바꾼다(`useOptimistic`). 액션은 다시 그리지 않으므로 받은 답으로 이 상태를 맞추고, 받지 않았으면 스위치가 돌아가며 이유가 한 줄 선다.
 */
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

export function ChannelTogglePanel({ kind, id, view }: {
    readonly kind: "team" | "project";
    readonly id: string;
    /** 서버가 읽은 켜짐. 읽지 못했으면 `undefined` 다 */
    readonly view: ChannelToggles | undefined;
})
{
    const [settled, setSettled] = useState(view);
    const [shown, flipShown] = useOptimistic(settled, (current: ChannelToggles | undefined, change: { readonly item: { readonly kind: ToggleKind; readonly id: string }; readonly on: boolean }) =>
        (current === undefined ? current : withToggle(current, change.item, change.on)));
    const [error, setError] = useState<string | null>(null);

    const flip = (row: MenuRow): void =>
    {
        const item: { readonly kind: ToggleKind; readonly id: string } = { kind: row.kind, id: row.id };
        const on = row.state !== "on";

        setError(null);
        startTransition(async () =>
        {
            flipShown({ item, on });

            const saved = await saveChannelToggleAction(kind, id, item, on);

            if (!saved.ok)
            {
                setError(saved.error);

                return;
            }

            setSettled((current) => (current === undefined ? current : withToggle(current, item, on)));
        });
    };

    return (
        <section aria-labelledby="channel-toggles-title" data-slot="channel-toggles" className="flex flex-col gap-2">
            <h3 id="channel-toggles-title" className="text-[length:var(--ui-text-sm)] font-medium">커넥터와 스킬</h3>
            {shown === undefined
                ? <ErrorText size="sm">목록을 불러오지 못했어요. 새로고침해 주세요.</ErrorText>
                : shown.apps.length + shown.skills.length === 0
                    ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">조직에 설치한 커넥터나 스킬이 없어요.</p>
                    : (
                        <>
                            {shown.editable ? null : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">채널의 멤버만 바꿀 수 있어요.</p>}
                            <Rows label="커넥터" rows={menuRows(shown.apps, shown.editable)} onFlip={flip} />
                            <Rows label="스킬" rows={menuRows(shown.skills, shown.editable)} onFlip={flip} />
                        </>
                    )}
            {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
        </section>
    );
}
