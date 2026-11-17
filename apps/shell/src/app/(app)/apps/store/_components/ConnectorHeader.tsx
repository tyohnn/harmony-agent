"use client";

import { useState } from "react";

import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Check, CircleCheck } from "@os-playground/ui/icons";

import { AppConnection } from "@/components/apps/AppConnection";
import { connectionCopy } from "@/components/apps/connection";
import { PANEL_LABELS } from "@/components/apps/connectorRows";
import { LogoTile } from "@/components/apps/LogoTile";

import type { ConnectorPage } from "../../_lib/loadConnectors";
import { ConnectorInstallSheet } from "./ConnectorInstallSheet";
import { ConnectorMenu } from "./ConnectorMenu";
import { headerStatus, type HeaderStatus } from "./connector-detail";

/** 헤더 오른쪽의 상태. 설치하기만 누르는 버튼이고 연결됨은 상태를 보이는 알약이다(눌러도 동작이 없다) */
function StatusControl({ page, status, onInstall }: { readonly page: ConnectorPage; readonly status: HeaderStatus; readonly onInstall: () => void })
{
    const { row } = page;

    switch (status.kind)
    {
        case "install":
            return <Button onClick={onInstall}>{status.label}</Button>;
        case "connected":
            return <Badge variant="secondary" className="h-(--control-height-md) px-3"><Check data-icon="inline-start" aria-hidden />{status.label}</Badge>;
        case "connect":
        case "reconnect":
        {
            const name = row.connections.find(({ appId }) => appId === status.appId)?.label ?? row.connector.name;

            return <AppConnection bare size="default" emphasis="primary" appId={status.appId} appName={name} initial={page.connections[status.appId]} />;
        }
    }
}

/**
 * 커넥터 상세의 헤더: 큰 로고 타일 · 이름과 검증 표시 · 한 줄 설명, 오른쪽 끝에 상태와 `···`. 설치 전이면 「설치하기」가 오른쪽 시트를 연다.
 *
 * ⚠ 끊긴 연결(`다시 연결하기`)은 헤더 밑에 이유 한 줄이 선다. 안 붙은 채로 본문 가운데 큰 패널이 서는 일은 없다.
 * ⚠ 검증 표시는 운영이 도메인 소유를 확인한 커넥터(`status === "verified"`)에만 선다.
 */
export function ConnectorHeader({ page }: { readonly page: ConnectorPage })
{
    const { row } = page;
    const { connector } = row;
    const [sheet, setSheet] = useState<"install" | "another" | undefined>(undefined);
    const status = headerStatus(row.installed, row.connections.map(({ appId }) => ({ appId, info: page.connections[appId] })));
    const brokenInfo = status.kind === "reconnect" ? page.connections[status.appId] : undefined;
    const reason = brokenInfo === undefined ? undefined : connectionCopy(brokenInfo)?.note;

    return (
        <header className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
                <LogoTile name={connector.name} src={connector.logo} size="xl" />
                <div className="flex min-w-0 flex-1 basis-64 flex-col gap-2">
                    <h1 className="flex items-center gap-2 font-[family-name:var(--font-heading)] text-[length:var(--heading-font-size-xl)] leading-[var(--heading-line-height-xl)] tracking-[var(--heading-letter-spacing)]" style={{ fontWeight: "var(--ui-font-weight)" }}>
                        {connector.name}
                        {connector.status === "verified" ? <CircleCheck className="size-5 shrink-0 text-muted-foreground" aria-label="검증됨" /> : null}
                    </h1>
                    {connector.description === undefined ? null : <p className="line-clamp-2 text-[length:var(--ui-text-md)] text-muted-foreground">{connector.description}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                    {row.installed
                        ? <div role="group" aria-label="연결 상태" className="flex items-center gap-2"><StatusControl page={page} status={status} onInstall={() => setSheet("install")} /><ConnectorMenu row={row} infos={page.connections} status={status} onAnother={() => setSheet("another")} /></div>
                        : <StatusControl page={page} status={status} onInstall={() => setSheet("install")} />}
                </div>
            </div>
            {status.kind === "reconnect" ? <p role="status" className="text-[length:var(--ui-text-sm)] text-warning">{reason ?? PANEL_LABELS.brokenTitle}</p> : null}
            <ConnectorInstallSheet row={row} another={sheet === "another"} open={sheet !== undefined} onOpenChange={(open) => setSheet(open ? sheet : undefined)} />
        </header>
    );
}
