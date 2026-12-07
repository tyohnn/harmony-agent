"use client";

import { useState, useTransition, type ReactNode } from "react";

import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Check, MoreActions } from "@os-playground/ui/icons";

import { startConnection } from "@/components/apps/AppConnection";
import { CONNECTION_LABELS, connectionCopy, type ConnectionInfo } from "@/components/apps/connection";
import { refreshToolsAction } from "@/app/(app)/_lib/appActions";
import { disconnectAppAction } from "@/app/(app)/_lib/connectionActions";

/**
 * 커넥터 줄의 오른쪽(2026-11-17, 실물 Claude 의 줄): 내 연결의 상태와 할 일 하나, 그리고 `···`.
 *
 * - 연결됨: 회색 「✓ 연결됨」 글. 앱이 알려 준 계정이 있으면 「{이름} 계정」이, 범위가 모자라면 그 안내와 「권한 더 받기」가 함께 선다(옛 「내 연결」 칸의 일, 2026-11-18).
 * - 미연결: 「미연결」과 「연결하기」. 늘 로그인(OAuth)이라 인가 서버로 간다(2026-11-18).
 * - 로그인 만료: 「로그인 만료」와 「다시 연결」. 옛 API 키로 맺은 연결도 여기에 선다.
 * - `···`: 도구 목록 새로고침 · 화면이 더하는 항목(다른 계정 연결 · 이름 바꾸기) · 연결 끊기.
 *
 * ⚠ 그 연결을 맺고 끊을 수 없는 사람(`manageable: false`)에게는 상태 글만 서고 단추와 연결 항목이 서지 않는다.
 * ⚠ 단추 이름은 「{이름} 연결하기」처럼 줄의 이름을 앞에 단다. 같은 화면에 연결이 여럿이어도 가린다.
 */
const label = (info: ConnectionInfo): { readonly text: string; readonly button?: string } =>
{
    switch (info.state)
    {
        case "connected":
            return { text: CONNECTION_LABELS.connected };
        case "needs-reconnect":
            return { text: CONNECTION_LABELS.needsReconnect, button: CONNECTION_LABELS.reconnect };
        default:
            return { text: CONNECTION_LABELS.notConnected, button: CONNECTION_LABELS.connect };
    }
};

/** 연결됨 옆의 한 줄: 연결한 계정이나 모자란 범위의 안내, 그리고 「권한 더 받기」 */
function ConnectedNote({ info, name, busy, manageable, onStepUp }: { readonly info: ConnectionInfo; readonly name: string; readonly busy: boolean; readonly manageable: boolean; readonly onStepUp: () => void })
{
    const copy = connectionCopy(info);

    return (
        <>
            {copy?.note === undefined ? null : <span className="text-[length:var(--ui-text-xs)] text-muted-foreground">{copy.note}</span>}
            {copy?.stepUpLabel === undefined || !manageable ? null : <Button variant="outline" size="sm" disabled={busy} aria-label={`${name} ${copy.stepUpLabel}`} onClick={onStepUp}>{copy.stepUpLabel}</Button>}
        </>
    );
}

export function ConnectorRowState({ appId, name, info, added = true, items }: {
    readonly appId: string;
    readonly name: string;
    /** 서버가 읽은 내 연결. 읽지 못했으면 `undefined` 이고 한 줄로 알린다 */
    readonly info: ConnectionInfo | undefined;
    /** 조직에 추가했는가. 추가하기 전이면 연결 대신 안내 한 줄이 선다 */
    readonly added?: boolean;
    /** `···` 에 더할 항목(`DropdownMenuItem`) */
    readonly items?: ReactNode;
})
{
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const [, startTransition] = useTransition();

    if (!added)
    {
        return <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">추가한 뒤에 연결해요.</span>;
    }

    if (info === undefined)
    {
        return <span role="alert" className="text-[length:var(--ui-text-xs)] text-destructive">{CONNECTION_LABELS.loadFailed}</span>;
    }

    const manageable = info.manageable !== false;
    const copy = info.protected ? label(info) : undefined;

    const connect = (): void =>
    {
        setBusy(true);
        setProblem(null);
        void startConnection(appId).then((failed) =>
        {
            if (failed !== undefined)
            {
                setBusy(false);
                setProblem(failed);
            }
        });
    };

    const run = (work: () => Promise<{ readonly ok: boolean; readonly error?: string }>): void =>
    {
        setProblem(null);
        startTransition(async () =>
        {
            const sent = await work();

            setProblem(sent.ok ? null : sent.error ?? null);
        });
    };

    return (
        <>
            {copy === undefined
                ? null
                : (
                    <span data-slot="app-connection" className="flex items-center gap-2 text-[length:var(--ui-text-sm)]">
                        {info.state === "needs-reconnect"
                            ? <span className="text-[length:var(--ui-text-xs)] font-medium text-warning">{copy.text}</span>
                            : <span className="flex items-center gap-1 text-muted-foreground">{info.state === "connected" ? <Check className="size-4" aria-hidden /> : null}{copy.text}</span>}
                        {info.state !== "connected" ? null : <ConnectedNote info={info} name={name} busy={busy} manageable={manageable} onStepUp={connect} />}
                        {copy.button === undefined || !manageable
                            ? null
                            : <Button variant="secondary" size="sm" disabled={busy} aria-label={`${name} ${copy.button}`} onClick={connect}>{copy.button}</Button>}
                    </span>
                )}
            {problem === null ? null : <span role="alert" className="text-[length:var(--ui-text-xs)] text-destructive">{problem}</span>}
            <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`${name} 메뉴`} />}><MoreActions aria-hidden /></DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-44">
                    <DropdownMenuItem onClick={() => run(() => refreshToolsAction(appId))}>도구 목록 새로고침</DropdownMenuItem>
                    {items}
                    {info.protected && manageable && info.state === "connected"
                        ? (
                            <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem onClick={() => run(() => disconnectAppAction(appId))}>{CONNECTION_LABELS.disconnect}</DropdownMenuItem>
                            </>
                        )
                        : null}
                </DropdownMenuContent>
            </DropdownMenu>
        </>
    );
}
