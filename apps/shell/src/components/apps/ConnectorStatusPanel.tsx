"use client";

import { useTransition, type ReactNode } from "react";
import Link from "next/link";

import { Button } from "@os-playground/ui/components/button";
import { TriangleAlert } from "@os-playground/ui/icons";

import { disconnectAppAction } from "@/app/(app)/_lib/connectionActions";

import { AppConnection } from "./AppConnection";
import { connectionCopy, type ConnectionInfo } from "./connection";
import { idleTitle, PANEL_LABELS, panelStateOf, type PanelState, type PanelUser } from "./connectorRows";
import { LogoTile } from "./LogoTile";

/**
 * 커넥터 상세에서 설치했지만 안 붙었거나 끊겼을 때 머리 밑에 서는 가운데 버전. 붙은 커넥터에는 서지 않는다.
 *
 * ⚠ `ConnectorStatusPanel` 은 그리기만 한다. 단추는 칸(`actions`)으로 받고, `ConnectorStatus` 가 연결을 읽어 `AppConnection`(연결하기 · 다시 연결)과
 *    「연결 끊기」를 끼워 준다. 연결 흐름을 여기서 다시 짜지 않는다.
 * ⚠ 「이 커넥터를 쓰는 에이전트」는 에이전트 정의의 MCP 서버 주소가 커넥터의 주소와 같은 것이다. 앱이 커넥터를 쓰는 관계는 아직 DB 에 없어 앱은 싣지 않는다.
 * ⚠ 이 연결 하나만 보인다. 커넥터에 연결이 여럿이면 버전을 세우지 않고 연결마다의 줄에 맡긴다(`apps/[id]/_components/OverviewApps`).
 * ⚠ **상태와 쓰는 에이전트는 서버가 읽어 넘긴다**(`apps/_lib/loadConnectors.ts`). 연결 끊기는 Server Action 이고(2026-11-12) 서버가 화면을 다시 그리면 버전이 바뀐다.
 */
export function ConnectorStatusPanel({ name, logo, state, reason, users, actions }: {
    readonly name: string;
    readonly logo?: string | undefined;
    readonly state: PanelState;
    /** 끊긴 이유의 한 줄 */
    readonly reason?: string | undefined;
    readonly users: ReadonlyArray<PanelUser>;
    readonly actions: ReactNode;
})
{
    const broken = state === "needs-reconnect";

    return (
        <div data-slot="connector-status-panel" data-state={state} className="flex flex-col items-center gap-4 rounded-xl border px-6 py-8 text-center">
            <LogoTile name={name} src={logo} />
            {broken
                ? (
                    <div className="flex flex-col items-center gap-1">
                        <h2 className="flex items-center gap-2 font-medium text-warning"><TriangleAlert className="size-4" aria-hidden />{PANEL_LABELS.brokenTitle}</h2>
                        {reason === undefined || reason.replace(/\.$/, "") === PANEL_LABELS.brokenTitle ? null : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{reason}</p>}
                    </div>
                )
                : <h2 className="font-medium">{idleTitle(name)}</h2>}
            {users.length === 0
                ? null
                : (
                    <div className="flex flex-col items-center gap-1 text-[length:var(--ui-text-sm)]">
                        <h3 className="text-muted-foreground">{PANEL_LABELS.users}</h3>
                        <ul aria-label={PANEL_LABELS.users} className="flex flex-wrap justify-center gap-x-3 gap-y-1">
                            {users.map((user) => (
                                <li key={user.id}>{user.href === undefined ? user.name : <Link href={user.href} className="underline-offset-4 hover:underline">{user.name}</Link>}</li>
                            ))}
                        </ul>
                    </div>
                )}
            <div className="flex items-center gap-2">{actions}</div>
        </div>
    );
}

/**
 * 연결 하나가 안 붙었거나 끊겼으면 버전을 세운다. 버전을 세우는지는 `panelStateOf` 가 정하고, 상세가 같은 함수로 물어 같은 연결의 단추를 아래에서 또 세우지 않는다.
 */
export function ConnectorStatus({ appId, name, logo, info, users }: {
    readonly appId: string;
    readonly name: string;
    readonly logo?: string | undefined;
    /** 서버가 읽은 연결 상태. 읽지 못했으면 `undefined` 이고 버전을 세우지 않는다 */
    readonly info: ConnectionInfo | undefined;
    /** 이 커넥터를 쓰는 에이전트 */
    readonly users: ReadonlyArray<PanelUser>;
})
{
    const [busy, startTransition] = useTransition();
    const state = panelStateOf(info);

    if (info === undefined || state === undefined)
    {
        return null;
    }

    const disconnect = (): void =>
    {
        startTransition(async () =>
        {
            await disconnectAppAction(appId, undefined);
        });
    };

    return (
        <ConnectorStatusPanel
            name={name}
            logo={logo}
            state={state}
            reason={connectionCopy(info)?.note}
            users={users}
            actions={(
                <>
                    {state === "needs-reconnect" && info.manageable !== false
                        ? <Button variant="outline" disabled={busy} aria-label={`${name} ${PANEL_LABELS.disconnect}`} onClick={disconnect}>{PANEL_LABELS.disconnect}</Button>
                        : null}
                    <AppConnection bare appId={appId} appName={name} initial={info} />
                </>
            )}
        />
    );
}
