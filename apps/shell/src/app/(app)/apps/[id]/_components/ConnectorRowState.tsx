"use client";

import { useState, useTransition, type ReactNode } from "react";

import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Check, MoreActions } from "@os-playground/ui/icons";

import { KeyDialog, startConnection } from "@/components/apps/AppConnection";
import { CONNECTION_LABELS, keyAction, type ConnectionInfo } from "@/components/apps/connection";
import { refreshToolsAction } from "@/app/(app)/_lib/appActions";
import { disconnectAppAction } from "@/app/(app)/_lib/connectionActions";

/**
 * 커넥터 줄의 오른쪽(2026-11-17, 실물 Claude 의 줄): 조직 전체 연결의 상태와 할 일 하나, 그리고 `···`.
 *
 * - 연결됨: 회색 「✓ 연결됨」 글뿐이다.
 * - 연결 안 됨: 「연결 안 됨」과 「연결하기」. 로그인(OAuth)을 받으면 인가 서버로 가고, 키만 받으면 API 키 창을 연다.
 * - 로그인 만료: 「로그인 만료」와 「다시 연결」.
 * - `···`: 도구 목록 새로고침 · (키를 받는 커넥터면) API 키 넣기 / 바꾸기 · 화면이 더하는 항목(다른 계정 연결 · 이름 바꾸기) · 연결 끊기.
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

export function ConnectorRowState({ appId, name, info, added = true, items }: {
    readonly appId: string;
    readonly name: string;
    /** 서버가 읽은 조직 전체 연결. 읽지 못했으면 `undefined` 이고 한 줄로 알린다 */
    readonly info: ConnectionInfo | undefined;
    /** 조직에 추가했는가. 추가하기 전이면 연결 대신 안내 한 줄이 선다 */
    readonly added?: boolean;
    /** `···` 에 더할 항목(`DropdownMenuItem`) */
    readonly items?: ReactNode;
})
{
    const [keying, setKeying] = useState(false);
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
    const key = info.protected && manageable ? keyAction(info) : undefined;
    const login = (info.methods ?? ["oauth"]).includes("oauth");

    const connect = (): void =>
    {
        if (!login)
        {
            setKeying(true);

            return;
        }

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
                    {key === undefined ? null : <DropdownMenuItem onClick={() => setKeying(true)}>{key}</DropdownMenuItem>}
                    {items}
                    {info.protected && manageable && info.state === "connected"
                        ? (
                            <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem onClick={() => run(() => disconnectAppAction(appId, undefined))}>{CONNECTION_LABELS.disconnect}</DropdownMenuItem>
                            </>
                        )
                        : null}
                </DropdownMenuContent>
            </DropdownMenu>
            {key === undefined && login ? null : <KeyDialog appId={appId} appName={name} open={keying} onOpenChange={setKeying} onSaved={() => undefined} />}
        </>
    );
}
