"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { Schema } from "effect";

import { Button } from "@os-playground/ui/components/button";
import { TriangleAlert } from "@os-playground/ui/icons";

import { listAgents } from "@/lib/agentsApi";
import { disconnectApp } from "@/lib/appsApi";
import { paths } from "@/lib/paths";
import { read } from "@/lib/request";

import { AppConnection } from "./AppConnection";
import { connectionCopy, type ConnectionInfo } from "./connection";
import { idleTitle, PANEL_LABELS, panelStateOf, type PanelState } from "./connectorRows";
import { LogoTile } from "./LogoTile";

/**
 * 커넥터 상세에서 설치했지만 안 붙었거나 끊겼을 때 머리 밑에 서는 가운데 판. 붙은 커넥터에는 서지 않는다.
 *
 * ⚠ `ConnectorStatusPanel` 은 그리기만 한다. 단추는 칸(`actions`)으로 받고, `ConnectorStatus` 가 연결을 읽어 `AppConnection`(연결하기 · 다시 연결하기)과
 *    「연결 끊기」를 끼워 준다. 연결 흐름을 여기서 다시 짜지 않는다.
 * ⚠ 「이 커넥터를 쓰는 에이전트」는 에이전트 정의의 MCP 서버 주소가 커넥터의 주소와 같은 것이다. 앱이 커넥터를 쓰는 관계는 아직 장부에 없어 앱은 싣지 않는다.
 * ⚠ 이 연결 하나만 보인다. 커넥터에 연결이 여럿이면 판을 세우지 않고 연결마다의 줄에 맡긴다(`ConnectorDetail`).
 */
export interface PanelUser
{
    readonly id: string;
    readonly name: string;
    readonly href?: string;
}

export function ConnectorStatusPanel({ name, logo, state, reason, users, actions }: {
    readonly name: string;
    readonly logo?: string | undefined;
    readonly state: PanelState;
    /** 끊긴 까닭의 한 줄 */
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

const Info = Schema.Struct({
    state: Schema.Literals(["not-connected", "connected", "needs-reconnect"]),
    protected: Schema.Boolean,
    reason: Schema.optionalKey(Schema.String),
    method: Schema.optionalKey(Schema.Literal("api_key")),
    methods: Schema.optionalKey(Schema.Array(Schema.Literals(["oauth", "api_key"]))),
    manageable: Schema.optionalKey(Schema.Boolean),
    account: Schema.optionalKey(Schema.Struct({ id: Schema.String, label: Schema.String })),
    missingScope: Schema.optionalKey(Schema.String),
    blockedTools: Schema.optionalKey(Schema.Array(Schema.String)),
});

/**
 * 연결 하나를 읽어 안 붙었거나 끊겼으면 판을 세운다. 판을 세웠는지는 `onTaken` 으로 알려, 같은 연결의 단추를 아래에서 또 세우지 않게 한다.
 */
export function ConnectorStatus({ appId, name, logo, url, onTaken }: {
    readonly appId: string;
    readonly name: string;
    readonly logo?: string | undefined;
    /** 커넥터의 주소. 같은 주소의 MCP 서버를 쓰는 에이전트를 찾는다 */
    readonly url: string;
    readonly onTaken: (taken: boolean) => void;
})
{
    const [info, setInfo] = useState<ConnectionInfo | undefined | null>(null);
    const [users, setUsers] = useState<ReadonlyArray<PanelUser>>([]);
    const [busy, setBusy] = useState(false);

    const load = useCallback((): void =>
    {
        void read(Info, paths.appConnectionApi(appId)).then(setInfo);
    }, [appId]);

    useEffect(load, [load]);

    useEffect(() =>
    {
        void listAgents().then((agents) => setUsers(agents
            .filter((agent) => agent.config.mcp_servers.some((server) => server.url === url))
            .map((agent) => ({ id: agent.id, name: agent.config.name, href: paths.agent(agent.id) }))));
    }, [url]);

    const state = info === null ? undefined : panelStateOf(info);

    useEffect(() => onTaken(state !== undefined), [state, onTaken]);

    if (info === null || info === undefined || state === undefined)
    {
        return null;
    }

    const disconnect = (): void =>
    {
        setBusy(true);
        void disconnectApp(appId).then(() =>
        {
            setBusy(false);
            load();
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
                    <AppConnection key={info.state} bare appId={appId} appName={name} initial={info} onChanged={load} />
                </>
            )}
        />
    );
}
