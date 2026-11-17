"use client";

import { useState } from "react";

import { PERMISSION_COPY, type AppPermission } from "@os-playground/apps";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";

import { AppPermissionsDialog } from "@/components/apps/AppPermissionsDialog";
import { ToolPermissions } from "@/components/apps/ToolPermissions";
import { issueText, type StoreConnectorRow } from "@/lib/store";
import type { ToolPermissionState } from "@/lib/toolPermissionsApi";

import { DetailSection } from "../../_components/detail/AppDetail";
import { AgentSection } from "../../_components/detail/Connections";
import type { AppDetail } from "../_lib/loadAppDetail";

import { permissionsOf } from "./StoreInstall";

/**
 * 앱 상세의 「권한」 탭(2026-11-17, 실물 Claude 의 Permissions). 위에서부터:
 *
 * - 「도구」: 커넥터의 도구를 읽기 · 쓰기로 묶고 도구마다 허용 · 승인 필요 · 막기를 고른다(`ToolPermissions`, 조직 소유자만 고치고 다른 사람에게는 읽기 전용).
 *   연결(계정)마다 앱 번호가 달라 정책도 연결마다 서므로, 연결이 여럿이면 연결 이름을 앞에 단다. 스캔한 도구가 없으면 읽기 전용 목록이다.
 * - 「허용한 권한」과 「권한 관리」(동의 고치기 · 앱이 한 일, `AppPermissionsDialog`).
 * - 조직 소유자에게 「에이전트 계정」(배포를 앱에 에이전트로 등록).
 */
function ToolList({ row }: { readonly row: StoreConnectorRow })
{
    const scan = row.scan;

    if (scan === undefined || !scan.listed)
    {
        return <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{scan?.auth === "oauth" ? "로그인한 뒤에 도구를 볼 수 있어요." : "아직 볼 수 있는 도구가 없어요."}</p>;
    }

    return (
        <ul className="flex flex-col gap-1">
            {scan.tools.map((tool) => (
                <li key={tool.name} className="flex items-center gap-2 text-[length:var(--ui-text-sm)]">
                    <span className="font-medium">{tool.title ?? tool.name}</span>
                    <Badge variant="outline">{tool.annotations?.readOnlyHint === true ? "읽기" : "쓰기"}</Badge>
                    {tool.widget ? <Badge variant="secondary">화면 있음</Badge> : null}
                </li>
            ))}
        </ul>
    );
}

/** 「도구」: 연결마다의 도구 권한. 스캔한 도구가 없으면 읽기 전용 목록과, 내 커넥터면 스캔이 든 확인할 것 */
function ToolsSection({ row, connections, permissions }: {
    readonly row: StoreConnectorRow;
    readonly connections: ReadonlyArray<{ readonly appId: string; readonly label?: string | undefined }>;
    readonly permissions: Readonly<Record<string, ToolPermissionState | undefined>>;
})
{
    const tools = row.scan?.tools ?? [];

    return (
        <DetailSection title="도구">
            {row.scan?.listed === true
                ? (
                    <div className="flex flex-col gap-6">
                        {connections.map(({ appId, label }) => (
                            <div key={appId} className="flex flex-col gap-2">
                                {connections.length > 1 ? <h3 className="text-[length:var(--ui-text-sm)] text-muted-foreground">{label ?? appId}</h3> : null}
                                <ToolPermissions appId={appId} tools={tools} initial={permissions[appId]} />
                            </div>
                        ))}
                    </div>
                )
                : <ToolList row={row} />}
            {row.mine && (row.scan?.issues.length ?? 0) > 0
                ? <ul aria-label="확인할 것" className="flex flex-col gap-1 text-[length:var(--ui-text-sm)] text-muted-foreground">{row.scan?.issues.map((issue, index) => <li key={index}>{issueText(issue)}</li>)}</ul>
                : null}
        </DetailSection>
    );
}

/** 「허용한 권한」과 「권한 관리」 창 */
function ConsentSection({ appId, granted }: { readonly appId: string; readonly granted: ReadonlyArray<AppPermission> })
{
    const [managing, setManaging] = useState(false);

    return (
        <DetailSection title="허용한 권한" action={<Button variant="outline" size="sm" onClick={() => setManaging(true)}>권한 관리</Button>}>
            {granted.length === 0
                ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">허용한 권한이 없어요.</p>
                : <ul className="flex flex-col gap-1 text-[length:var(--ui-text-sm)]">{granted.map((permission) => <li key={permission}>{PERMISSION_COPY[permission].title}</li>)}</ul>}
            {managing ? <AppPermissionsDialog appId={appId} open onOpenChange={setManaging} /> : null}
        </DetailSection>
    );
}

export function PermissionsTab({ detail }: { readonly detail: AppDetail })
{
    switch (detail.kind)
    {
        case "connector":
        {
            const { row, permissions, mine } = detail.page;

            return (
                <>
                    <ToolsSection row={row} connections={row.connections} permissions={permissions} />
                    {row.connections.map(({ appId, label }) => <AgentSection key={appId} appId={appId} appName={label ?? row.connector.name} mine={mine[appId]} />)}
                </>
            );
        }
        case "org":
        {
            const { detail: app, connectors, mine } = detail.page;
            const attached = connectors?.find((row) => row.connector.id === app.connectorId);

            return (
                <>
                    {app.connected && attached !== undefined ? <ToolsSection row={attached} connections={[{ appId: app.id, label: app.name }]} permissions={{ [app.id]: detail.permissions }} /> : null}
                    <AgentSection appId={app.id} appName={app.name} mine={mine} />
                </>
            );
        }
        case "store":
        {
            const { row, mine } = detail.page;

            return (
                <>
                    <ConsentSection appId={row.listing.slug} granted={detail.granted ?? permissionsOf(row)} />
                    <AgentSection appId={row.listing.slug} appName={row.read.displayName} mine={mine} />
                </>
            );
        }
        case "installed":
        {
            const { app, mine } = detail.page;

            return (
                <>
                    <ConsentSection appId={app.id} granted={app.granted} />
                    <AgentSection appId={app.id} appName={app.name} mine={mine} />
                </>
            );
        }
        default:
            return <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">이 앱에는 정할 권한이 없어요.</p>;
    }
}
