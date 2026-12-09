"use client";

import { startTransition, useOptimistic, useState } from "react";
import Link from "next/link";

import { Switch } from "@os-playground/ui/components/switch";
import { cn } from "@os-playground/ui/lib/utils";

import { ErrorText } from "@/components/screen/ErrorText";
import { paths } from "@/lib/paths";
import { appGroups, withToggle, type AppGroup, type ChannelToggles, type MenuRow, type ToggleKind } from "@/lib/toggles";
import { useHydrated } from "@/lib/useHydrated";
import { saveChannelToggleAction } from "@/app/(app)/_lib/toggleActions";

/**
 * 채널의 켜기 설정(2026-11-11, 세 층 가운데 켜기). 팀 설정과 프로젝트 화면의 「앱」 탭이 끼운다. 앱마다 이름 · 스위치 · 「연결 필요」이고,
 * 켜진 앱의 줄 아래에 그 앱의 스킬이 선다(`appGroups`).
 *
 * ⚠ 채널 하나에 설정 하나이고, 채널의 목적을 고칠 수 있는 사람만 바꾼다. 바꿀 수 없는 사람에게는 스위치가 읽기 전용으로 선다(`menuRows` 의 `locked`).
 * ⚠ 켜짐은 창 · 탭을 연 주소를 보고 서버가 읽어 넘긴다(`(app)/_lib/loadChannelDialogs.ts` · `projects/_lib/loadProjectTab.ts`). 스위치는 Server Action 이고(`toggleActions.ts`) 답을 기다리지 않고
 *    먼저 바꾼다(`useOptimistic`). 액션은 다시 그리지 않으므로 받은 답으로 이 상태를 맞추고, 받지 않았으면 스위치가 돌아가며 이유가 한 줄 선다.
 * ⚠ 그래서 꺼 둔 앱을 켜도 그 앱의 스킬은 창을 다시 열 때 선다. 끈 앱의 스킬은 바로 사라진다.
 * ⚠ 스위치는 하이드레이션 전에도 보이고 그때 누른 것은 사라진다. 동작이 붙으면 `data-hydrated` 가 서고 e2e 는 그 표시를 기다린다(`useHydrated`).
 */
function Row({ row, nested, onFlip }: { readonly row: MenuRow; readonly nested: boolean; readonly onFlip: (row: MenuRow) => void })
{
    return (
        <li className={cn("flex min-h-9 items-center gap-3", nested && "pl-4")} data-slot={nested ? "toggle-skill" : "toggle-app"}>
            <span className={cn("truncate", nested && "text-muted-foreground")}>{row.name}</span>
            {row.state === "connect"
                ? <Link href={paths.connectors()} className="ml-auto text-[length:var(--ui-text-xs)] text-muted-foreground hover:underline">연결 필요</Link>
                : <Switch className="ml-auto" checked={row.state === "on"} disabled={row.locked} aria-label={row.name} onCheckedChange={() => onFlip(row)} />}
        </li>
    );
}

function Groups({ groups, onFlip }: { readonly groups: ReadonlyArray<AppGroup>; readonly onFlip: (row: MenuRow) => void })
{
    return (
        <ul aria-label="앱" className="flex flex-col">
            {groups.flatMap((group) => [
                ...(group.app === null ? [] : [<Row key={group.app.id} row={group.app} nested={false} onFlip={onFlip} />]),
                ...group.skills.map((skill) => <Row key={skill.id} row={skill} nested={group.app !== null} onFlip={onFlip} />),
            ])}
        </ul>
    );
}

export function ChannelTogglePanel({ kind, id, view }: {
    readonly kind: "project";
    readonly id: string;
    /** 서버가 읽은 켜짐. 읽지 못했으면 `undefined` 다 */
    readonly view: ChannelToggles | undefined;
})
{
    const [settled, setSettled] = useState(view);
    const [shown, flipShown] = useOptimistic(settled, (current: ChannelToggles | undefined, change: { readonly item: { readonly kind: ToggleKind; readonly id: string }; readonly on: boolean }) =>
        (current === undefined ? current : withToggle(current, change.item, change.on)));
    const [error, setError] = useState<string | null>(null);
    const hydrated = useHydrated();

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
        <section aria-labelledby="channel-toggles-title" data-slot="channel-toggles" data-hydrated={hydrated ? "" : undefined} className="flex flex-col gap-2">
            <h3 id="channel-toggles-title" className="text-[length:var(--ui-text-sm)] font-medium">앱</h3>
            {shown === undefined
                ? <ErrorText size="sm">목록을 불러오지 못했어요. 새로고침해 주세요.</ErrorText>
                : shown.apps.length + shown.skills.length === 0
                    ? (
                        <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">
                            조직에 설치한 앱이 없어요. <Link href={paths.apps()} className="underline underline-offset-2">앱 보기</Link>
                        </p>
                    )
                    : (
                        <>
                            {shown.editable ? null : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">채널의 멤버만 바꿀 수 있어요.</p>}
                            <Groups groups={appGroups(shown, shown.editable)} onFlip={flip} />
                        </>
                    )}
            {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
        </section>
    );
}
