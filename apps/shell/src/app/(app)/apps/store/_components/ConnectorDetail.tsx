"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { AppConsent, toggled } from "@/components/apps/AppConsent";
import { AppConnection } from "@/components/apps/AppConnection";
import type { ConnectionInfo } from "@/components/apps/connection";
import { panelStateOf } from "@/components/apps/connectorRows";
import { ConnectorStatus } from "@/components/apps/ConnectorStatusPanel";
import { ToolPermissions } from "@/components/apps/ToolPermissions";
import { LogoTile } from "@/components/apps/LogoTile";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { installConnectorAction, renameConnectionAction } from "@/app/(app)/_lib/connectionActions";
import { paths } from "@/lib/paths";
import { issueText, type StoreConnectorRow } from "@/lib/store";
import { ErrorText } from "@/components/screen/ErrorText";
import { consentItems, type AppPermission } from "@os-playground/apps";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@os-playground/ui/components/field";
import { Input } from "@os-playground/ui/components/input";
import { ExternalLink, MoreActions } from "@os-playground/ui/icons";

import { authMeta, connectorDetail, hostOf } from "../../_components/appMeta";
import { AppDetailFrame, meta, MetaList, OverviewColumns } from "../../_components/detail/AppDetail";
import { AgentSection, ConnectionStates } from "../../_components/detail/Connections";
import { ConnectorSection, SkillSection, type ConnectorRowItem } from "../../_components/detail/DetailSections";
import type { ConnectorPage } from "../../_lib/loadConnectors";

/**
 * 스토어의 커넥터 하나(7c-1). 무엇을 하는지 · 연결 방식 · 도구 목록을 보이고, 이 조직에 설치하면 그 자리에서 로그인이나 API 키로 연결한다.
 * 2026-11-17 에 앱 상세의 한 모양(`AppDetailFrame`)으로 옮겼다: 머리의 주된 단추는 설치 전 「조직에 설치하기」, 설치 뒤 「다른 계정 연결하기」이고,
 * 개요의 「커넥터」 카드에 연결마다 줄이 서며, 도구와 도구 권한은 「권한」 탭에 선다.
 *
 * ⚠ 주소 프레임이 있으면(수파베이스의 프로젝트 ref 등) 설치할 때 그 칸을 채운다. 채운 값은 서버 주소에 한 마디로만 들어간다.
 * ⚠ 서버가 이벤트를 알리면 「배포 실행」를 청한다. 동의 화면은 설치한 앱의 것과 같다(`AppConsent`).
 * ⚠ 도구 목록은 마지막 스캔에서 읽는다. 로그인해야 도구를 주는 서버는 연결한 뒤 개발자 화면에서 다시 스캔하면 선다.
 * ⚠ 설치한 뒤에는 「다른 계정 연결하기」로 같은 커넥터의 연결을 더한다(2026-11-06). 사람은 연결 이름만 적고 앱 번호는 커널이 짓는다.
 *    연결이 여럿이면 연결마다 이름과 연결 단추가 서고, 이름은 「이름 바꾸기」로 고친다(앱 번호는 그대로다).
 * ⚠ **커넥터 · 연결마다의 상태 · 도구 권한 · 쓰는 에이전트는 서버가 함께 읽어 넘긴다**(`ConnectorPage`, `apps/_lib/loadConnectors.ts`). 설치 · 이름 바꾸기 · 연결 끊기 · 키 저장 ·
 *    도구 권한 저장은 Server Action 이고 끝나면 서버가 다시 그린다(2026-11-12).
 */

function ToolList({ row }: { readonly row: StoreConnectorRow })
{
    const scan = row.scan;

    if (scan === undefined || !scan.listed)
    {
        return <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{scan?.auth === "oauth" ? "로그인한 뒤에 도구를 볼 수 있어요." : row.installed ? "아직 볼 수 있는 도구가 없어요." : "연결하면 도구를 볼 수 있어요."}</p>;
    }

    return (
        <ul className="flex flex-col gap-1">
            {scan.tools.map((tool) => (
                <li key={tool.name} className="flex items-center gap-2 text-[length:var(--ui-text-sm)]">
                    <span className="font-medium">{tool.title ?? tool.name}</span>
                    {tool.annotations?.readOnlyHint === true ? <Badge variant="outline">읽기</Badge> : <Badge variant="outline">쓰기</Badge>}
                    {tool.widget ? <Badge variant="secondary">화면 있음</Badge> : null}
                </li>
            ))}
        </ul>
    );
}

/**
 * 설치한 커넥터의 「도구」 영역은 도구 권한(2026-11-08)이다. 연결마다 앱 번호가 달라 정책도 연결마다 서므로, 연결이 여럿이면 연결 이름을 앞에 단다.
 * 스캔한 도구가 없거나 설치하지 않았으면 읽기 전용 목록(`ToolList`)을 그대로 보인다.
 */
function PermissionSections({ page }: { readonly page: ConnectorPage })
{
    const { row } = page;
    const tools = row.scan?.tools ?? [];

    return (
        <div className="flex flex-col gap-6">
            {row.connections.map(({ appId, label }) => (
                <div key={appId} className="flex flex-col gap-2">
                    {row.connections.length > 1 ? <h3 className="text-[length:var(--ui-text-sm)] text-muted-foreground">{label ?? appId}</h3> : null}
                    <ToolPermissions appId={appId} tools={tools} initial={page.permissions[appId]} />
                </div>
            ))}
        </div>
    );
}

/** 설치하기의 칸(주소 프레임의 변수 · 「배포 실행」 동의)과 그 상태. 단추는 머리의 「조직에 설치하기」다 */
function useInstaller(row: StoreConnectorRow)
{
    const requested: ReadonlyArray<AppPermission> = row.scan?.events === true ? ["agent.wake"] : [];
    const [values, setValues] = useState<Readonly<Record<string, string>>>({});
    const [chosen, setChosen] = useState<ReadonlySet<AppPermission>>(new Set(requested));
    const [saving, startTransition] = useTransition();
    const [error, setError] = useState<string | null>(null);

    const install = (label?: string, onInstalled?: () => void): void =>
    {
        setError(null);
        startTransition(async () =>
        {
            const sent = await installConnectorAction(row.connector.slug, values, [...chosen], label);

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            onInstalled?.();
        });
    };

    return { requested, values, setValues, chosen, setChosen, saving, error, install };
}

type Installer = ReturnType<typeof useInstaller>;

function InstallFields({ row, installer }: { readonly row: StoreConnectorRow; readonly installer: Installer })
{
    const { requested, values, setValues, chosen, setChosen, saving } = installer;

    if ((row.connector.variables ?? []).length === 0 && requested.length === 0)
    {
        return null;
    }

    return (
        <section aria-label="설치" className="flex flex-col gap-4">
            {(row.connector.variables ?? []).map((variable) => (
                <Field key={variable.name}>
                    <FieldLabel htmlFor={`variable-${variable.name}`}>{variable.label}{variable.required ? "" : " (선택)"}</FieldLabel>
                    <Input id={`variable-${variable.name}`} value={values[variable.name] ?? ""} onChange={(event) => setValues({ ...values, [variable.name]: event.target.value })} />
                    {variable.description === undefined ? null : <FieldDescription>{variable.description}</FieldDescription>}
                </Field>
            ))}
            {requested.length === 0
                ? null
                : <AppConsent items={consentItems({ permissions: requested }, undefined, "install")} chosen={chosen} disabled={saving} onToggle={(permission, on) => setChosen((current) => toggled(current, permission, on))} />}
        </section>
    );
}

/** 「다른 계정 연결하기」의 폼. 연결 이름을 받아 같은 커넥터의 연결을 하나 더 세운다. 커넥터 카드의 맨 밑에 선다 */
function AnotherConnection({ row, onClose }: { readonly row: StoreConnectorRow; readonly onClose: () => void })
{
    const [label, setLabel] = useState("");
    const installer = useInstaller(row);

    return (
        <section aria-label="다른 계정 연결하기" className="flex flex-col gap-4">
            <Field>
                <FieldLabel htmlFor="connection-label">연결 이름</FieldLabel>
                <Input id="connection-label" placeholder="예: 개인 계정" value={label} onChange={(event) => setLabel(event.target.value)} />
            </Field>
            <InstallFields row={row} installer={installer} />
            {installer.error === null ? null : <ErrorText size="sm">{installer.error}</ErrorText>}
            <div className="flex gap-2">
                <Button disabled={installer.saving || label.trim() === ""} onClick={() => installer.install(label, onClose)}>연결하기</Button>
                <Button variant="ghost" disabled={installer.saving} onClick={onClose}>닫기</Button>
            </div>
        </section>
    );
}

/** 연결 하나의 이름 고치기. 줄의 `···` › 「이름 바꾸기」로 펼친 자리에 선다. 앱 번호는 그대로다 */
function RenameConnection({ appId, name, onDone }: { readonly appId: string; readonly name: string; readonly onDone: () => void })
{
    const [draft, setDraft] = useState(name);
    const [saving, startTransition] = useTransition();
    const [error, setError] = useState<string | null>(null);

    const save = (): void =>
    {
        setError(null);
        startTransition(async () =>
        {
            const sent = await renameConnectionAction(appId, draft);

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            onDone();
        });
    };

    return (
        <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
                <Input aria-label={`${name} 연결 이름`} value={draft} onChange={(event) => setDraft(event.target.value)} className="max-w-xs" autoFocus />
                <Button size="sm" disabled={saving || draft.trim() === ""} onClick={save}>저장하기</Button>
                <Button size="sm" variant="ghost" disabled={saving} onClick={onDone}>닫기</Button>
            </div>
            {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
        </div>
    );
}

/**
 * 커넥터 카드의 줄들. 연결(계정)마다 줄 하나이고, 줄의 오른쪽은 연결 단추, 펼치면 접근하는 곳이다.
 * 연결이 하나이고 안 붙었거나 끊겼으면 그 줄을 펼쳐 가운데 버전(`ConnectorStatus`, 쓰는 에이전트와 연결 단추)을 세우고 줄의 단추는 버전이 갖는다.
 * 연결이 여럿이면 줄마다 `···` › 「이름 바꾸기」가 선다.
 */
function connectionRows(page: ConnectorPage, renaming: string | null, setRenaming: (appId: string | null) => void): ReadonlyArray<ConnectorRowItem>
{
    const { row } = page;
    const { connector, connections } = row;
    const host = hostOf(connector.url);
    const [only] = connections.length === 1 ? connections : [];
    const taken = only !== undefined && panelStateOf(page.connections[only.appId]) !== undefined;
    const many = connections.length > 1;

    if (!row.installed)
    {
        return [{ key: connector.slug, name: connector.name, logo: connector.logo, state: <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">조직에 설치한 뒤에 연결해요.</span>, detail: connectorDetail(undefined, host) }];
    }

    return connections.map(({ appId, label }): ConnectorRowItem =>
    {
        const name = label ?? connector.name;
        const info = page.connections[appId];

        return {
            key: appId,
            name,
            logo: connector.logo,
            state: taken ? null : <AppConnection appId={appId} appName={name} initial={info} />,
            menu: many
                ? (
                    <DropdownMenu>
                        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`${name} 메뉴`} />}><MoreActions aria-hidden /></DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="min-w-40">
                            <DropdownMenuItem onClick={() => setRenaming(appId)}>이름 바꾸기</DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                )
                : undefined,
            detail: renaming === appId
                ? <RenameConnection appId={appId} name={name} onDone={() => setRenaming(null)} />
                : (
                    <div className="flex flex-col gap-2">
                        {taken ? <ConnectorStatus appId={appId} name={name} logo={connector.logo} info={info} users={page.users} /> : <span>{connectorDetail(info, host)}</span>}
                        <ConnectionStates appId={appId} appName={name} org={info} mine={page.mine[appId]} />
                    </div>
                ),
            expanded: renaming === appId || taken,
        };
    });
}

/** 권한 탭: 도구(설치 뒤 스캔한 도구가 있으면 도구 권한)와, 내 커넥터면 스캔이 든 확인할 것 */
function ToolsTab({ page }: { readonly page: ConnectorPage })
{
    const { row } = page;

    return (
        <section aria-labelledby="connector-tools" className="flex flex-col gap-2">
            {row.installed && row.scan?.listed === true
                ? <PermissionSections page={page} />
                : (
                    <>
                        <h2 id="connector-tools" className="font-medium">도구</h2>
                        <ToolList row={row} />
                    </>
                )}
            {row.mine && (row.scan?.issues.length ?? 0) > 0
                ? <ul aria-label="확인할 것" className="flex flex-col gap-1 text-[length:var(--ui-text-sm)] text-muted-foreground">{row.scan?.issues.map((issue, index) => <li key={index}>{issueText(issue)}</li>)}</ul>
                : null}
        </section>
    );
}

function Detail({ page }: { readonly page: ConnectorPage })
{
    const router = useRouter();
    const { row } = page;
    const { connector } = row;
    const installer = useInstaller(row);
    const [adding, setAdding] = useState(false);
    const [renaming, setRenaming] = useState<string | null>(null);
    const [only] = row.connections.length === 1 ? row.connections : [];

    return (
        <AppDetailFrame
            back={{ label: "앱", href: paths.apps() }}
            logo={<LogoTile name={connector.name} src={connector.logo} />}
            name={connector.name}
            subtitle={[connector.owner.kind === "platform" ? "기본 제공" : "내 커넥터", connector.description].filter((part) => part !== undefined).join(" · ")}
            badges={row.installed ? <Badge variant="secondary">설치됨</Badge> : null}
            actions={(
                <>
                    <DropdownMenu>
                        <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={`${connector.name} 메뉴`} />}><MoreActions aria-hidden /></DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="min-w-44">
                            <DropdownMenuItem onClick={() => router.push(paths.myApps())}>내 앱에서 보기</DropdownMenuItem>
                            {connector.docsUrl === undefined ? null : <DropdownMenuItem onClick={() => window.open(connector.docsUrl, "_blank", "noreferrer")}><ExternalLink aria-hidden />서비스 문서</DropdownMenuItem>}
                        </DropdownMenuContent>
                    </DropdownMenu>
                    {row.installed
                        ? <Button variant="outline" disabled={adding} onClick={() => setAdding(true)}>다른 계정 연결하기</Button>
                        : <Button disabled={installer.saving} onClick={() => installer.install()}>조직에 설치하기</Button>}
                </>
            )}
            notice={installer.error === null ? null : <ErrorText size="sm">{installer.error}</ErrorText>}
            overview={(
                <>
                    {row.installed ? null : <InstallFields row={row} installer={installer} />}
                    <OverviewColumns
                        main={(
                            <>
                                <ConnectorSection
                                    rows={connectionRows(page, renaming, setRenaming)}
                                    {...(adding ? { footer: <AnotherConnection row={row} onClose={() => setAdding(false)} /> } : {})}
                                />
                                <SkillSection rows={[]} />
                            </>
                        )}
                        aside={(
                            <MetaList
                                entries={[
                                    meta("만든 곳", connector.owner.kind === "platform" ? "기본 제공" : "내 커넥터"),
                                    meta("안전과 접근", hostOf(connector.url)),
                                    meta("인증", (only === undefined ? undefined : authMeta(page.connections[only.appId])) ?? authMeta({ protected: row.methods.length > 0, methods: row.methods })),
                                    meta("분류", connector.category),
                                    connector.docsUrl === undefined ? undefined : meta("문서", <a href={connector.docsUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline-offset-4 hover:underline">서비스 문서<ExternalLink className="size-3.5" aria-hidden /></a>),
                                ]}
                            />
                        )}
                    />
                </>
            )}
            permissions={(
                <>
                    <ToolsTab page={page} />
                    {row.connections.map(({ appId, label }) => <AgentSection key={appId} appId={appId} appName={label ?? connector.name} mine={page.mine[appId]} />)}
                </>
            )}
        />
    );
}

export function ConnectorDetail({ page }: { readonly page: ConnectorPage | undefined })
{
    if (page === undefined)
    {
        return <ScreenFrame title="커넥터" back={{ label: "앱", href: paths.apps() }} width="content"><ErrorText>커넥터를 찾지 못했어요.</ErrorText></ScreenFrame>;
    }

    return <Detail page={page} />;
}
