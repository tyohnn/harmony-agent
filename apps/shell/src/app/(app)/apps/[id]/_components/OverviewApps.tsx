"use client";

import { useState } from "react";

import { Badge } from "@os-playground/ui/components/badge";
import { DropdownMenuItem } from "@os-playground/ui/components/dropdown-menu";
import { ExternalLink } from "@os-playground/ui/icons";

import { SkillAddMenu } from "@/app/(app)/skills/_components/SkillAddMenu";
import { paths } from "@/lib/paths";
import { logoSrc } from "@/lib/store";
import { useViewer } from "@/lib/useViewer";

import { authMeta, dateLabel, hostOf } from "../../_components/appMeta";
import { CategoryChips, DeveloperValue, meta, MetaList, MoreLinks, OverviewColumns, safetyLine } from "../../_components/detail/AppDetail";
import { MyConnection } from "../../_components/detail/Connections";
import { ConnectorSection, SkillSection, type ConnectorRowItem } from "../../_components/detail/DetailSections";
import { orgSource } from "../../_components/myApps";
import { signInLabel, skillEntryPath } from "../_lib/appDetail";
import type { AppDetail } from "../_lib/loadAppDetail";

import { ConnectorAddDialog, RenameConnection } from "./ConnectorInstall";
import { ConnectorRowState } from "./ConnectorRowState";
import { toolsOf } from "./connectorTools";
import { OrgConnector } from "./OrgConnector";

/**
 * 커넥터 · 조직 앱 · 붙여 넣은 앱의 개요(2026-11-17, 앱 상세의 탭).
 *
 * - 커넥터: 「커넥터」 카드에 연결(계정)마다 줄이 선다. 줄의 `···` 에 「다른 계정 연결」과(연결이 여럿이면) 「이름 바꾸기」가 서고, 연결이 하나이고 안 붙었거나 끊겼으면
 *   연결 단추는 줄의 오른쪽과 펼친 자리의 「내 연결」에만 서고 가운데 버전은 두지 않는다(2026-11-17, 실물 Claude 의 펼친 줄). 스킬은 없다.
 * - 조직 앱: 이은 커넥터(또는 소유자의 「커넥터 연결하기」)와 「스킬」(누르면 「파일」 탭의 그 스킬, 머리의 「스킬 추가」).
 * - 붙여 넣은 앱: 앱의 서버 줄과 앱에 든 스킬(읽기 전용).
 *
 * ⚠ 커넥터 상세는 따로 없다. 같은 커넥터의 연결 번호(`linear-ab12`)로 들어와도 이 커넥터의 상세다(`loadAppDetail`).
 */
function connectionRows(detail: Extract<AppDetail, { readonly kind: "connector" }>, renaming: string | null, setRenaming: (appId: string | null) => void, onAnother: () => void): ReadonlyArray<ConnectorRowItem>
{
    const { page } = detail;
    const { row } = page;
    const { connector, connections } = row;
    const many = connections.length > 1;

    if (!row.installed)
    {
        return [{
            key: connector.slug,
            name: connector.name,
            logo: connector.logo,
            state: <ConnectorRowState appId={connector.slug} name={connector.name} info={undefined} added={false} />,
            url: connector.url,
            signIn: signInLabel(undefined, connector.auth.type),
            tools: toolsOf(row, undefined),
        }];
    }

    return connections.map(({ appId, label }): ConnectorRowItem =>
    {
        const name = label ?? connector.name;
        const info = page.connections[appId];
        const mine = page.mine[appId];

        return {
            key: appId,
            name,
            logo: connector.logo,
            state: (
                <ConnectorRowState
                    appId={appId}
                    name={name}
                    info={info}
                    items={(
                        <>
                            <DropdownMenuItem onClick={onAnother}>다른 계정 연결</DropdownMenuItem>
                            {many ? <DropdownMenuItem onClick={() => setRenaming(appId)}>이름 바꾸기</DropdownMenuItem> : null}
                        </>
                    )}
                />
            ),
            url: connector.url,
            signIn: signInLabel(info, connector.auth.type),
            tools: toolsOf(row, paths.appPermissions(detail.id), page.liveTools[appId]),
            mine: mine === undefined ? undefined : <MyConnection appId={appId} appName={name} mine={mine} />,
            extra: renaming === appId ? <RenameConnection appId={appId} name={name} onDone={() => setRenaming(null)} /> : undefined,
            defaultOpen: true,
            expanded: renaming === appId,
        };
    });
}

export function ConnectorOverview({ detail }: { readonly detail: Extract<AppDetail, { readonly kind: "connector" }> })
{
    const { page } = detail;
    const { row } = page;
    const { connector } = row;
    const [renaming, setRenaming] = useState<string | null>(null);
    const [another, setAnother] = useState(false);
    const [only] = row.connections.length === 1 ? row.connections : [];

    return (
        <>
            {connector.description === undefined ? null : <p>{connector.description}</p>}
            <OverviewColumns
                main={(
                    <>
                        <ConnectorSection rows={connectionRows(detail, renaming, setRenaming, () => setAnother(true))} />
                        <SkillSection rows={[]} />
                    </>
                )}
                aside={(
                    <MetaList
                        entries={[
                            meta("개발사", <DeveloperValue name={connector.owner.kind === "platform" ? "기본 제공" : "내 커넥터"} verified={connector.owner.kind === "platform" || connector.status === "verified"} />),
                            meta("안전과 접근", safetyLine(hostOf(connector.url))),
                            meta("인증", (only === undefined ? undefined : authMeta(page.connections[only.appId])) ?? authMeta({ protected: row.methods.length > 0, methods: row.methods })),
                            connector.category === undefined ? undefined : meta("분류", <CategoryChips items={[connector.category]} />),
                            meta("더 알아보기", <MoreLinks links={[{ label: "문서", href: connector.docsUrl }]} />),
                        ]}
                    />
                )}
            />
            {row.installed ? <ConnectorAddDialog row={row} another open={another} onOpenChange={setAnother} /> : null}
        </>
    );
}

export function OrgOverview({ detail }: { readonly detail: Extract<AppDetail, { readonly kind: "org" }> })
{
    const viewer = useViewer();
    const { detail: app, connection, connectors, mine } = detail.page;
    const attached = connectors?.find((row) => row.connector.id === app.connectorId);
    const source = orgSource(app.createdBy, viewer);

    return (
        <OverviewColumns
            main={(
                <>
                    <OrgConnector detail={app} connection={connection} connectors={connectors} mine={mine} />
                    <SkillSection
                        label="앱의 스킬"
                        action={app.canAddSkills ? <SkillAddMenu appId={app.id} /> : undefined}
                        rows={app.skillRows.map((skill) => ({
                            key: skill.id,
                            name: skill.name,
                            description: skill.description,
                            href: paths.appFiles(detail.id, skillEntryPath(skill.name)),
                            tags: (
                                <>
                                    {skill.pending === 0 ? null : <Badge variant="secondary">{`제안 ${skill.pending}개`}</Badge>}
                                    <Badge variant="outline">{skill.current === undefined ? "승인 전" : `v${skill.current}`}</Badge>
                                </>
                            ),
                        }))}
                    />
                </>
            )}
            aside={(
                <MetaList
                    entries={[
                        meta("개발사", <DeveloperValue name={source} verified={false} />),
                        meta("안전과 접근", safetyLine(attached === undefined ? undefined : hostOf(attached.connector.url))),
                        meta("인증", app.connected ? authMeta(connection) : "필요 없음"),
                        meta("만든 날", dateLabel(app.createdAt)),
                    ]}
                />
            )}
        />
    );
}

export function InstalledOverview({ detail }: { readonly detail: Extract<AppDetail, { readonly kind: "installed" }> })
{
    const { app, connection, mine } = detail.page;
    const host = hostOf(app.server.url);

    return (
        <>
            {app.description === undefined ? null : <p>{app.description}</p>}
            <OverviewColumns
                main={(
                    <>
                        <ConnectorSection
                            rows={[{
                                key: app.id,
                                name: app.name,
                                logo: logoSrc(app.logo),
                                state: <ConnectorRowState appId={app.id} name={app.name} info={connection} />,
                                url: app.server.url,
                                signIn: signInLabel(connection),
                                mine: mine === undefined ? undefined : <MyConnection appId={app.id} appName={app.name} mine={mine} />,
                                defaultOpen: true,
                            }]}
                        />
                        <SkillSection rows={(app.skills ?? []).map((skill) => ({ key: skill.name, name: skill.name, description: skill.description }))} />
                    </>
                )}
                aside={<MetaList entries={[meta("안전과 접근", safetyLine(host)), meta("인증", authMeta(connection))]} />}
            />
        </>
    );
}
