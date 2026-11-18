"use client";

import { useState, useTransition } from "react";
import Link from "next/link";

import { AppConsent, toggled } from "@/components/apps/AppConsent";
import { AppConnection } from "@/components/apps/AppConnection";
import type { ConnectionInfo } from "@/components/apps/connection";
import { panelStateOf } from "@/components/apps/connectorRows";
import { ConnectorStatus } from "@/components/apps/ConnectorStatusPanel";
import { ToolPermissions } from "@/components/apps/ToolPermissions";
import { LogoTile } from "@/components/apps/LogoTile";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { installConnectorAction, renameConnectionAction } from "@/app/(app)/_lib/connectionActions";
import { paths } from "@/lib/paths";
import { authLabel, issueText, type StoreConnectorRow } from "@/lib/store";
import { ErrorText } from "@/components/screen/ErrorText";
import { consentItems, type AppPermission } from "@os-playground/apps";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { Field, FieldDescription, FieldLabel } from "@os-playground/ui/components/field";
import { Input } from "@os-playground/ui/components/input";
import { ExternalLink } from "@os-playground/ui/icons";

import type { ConnectorPage } from "../../_lib/loadConnectors";

/**
 * 스토어의 커넥터 하나(7c-1). 무엇을 하는지 · 연결 방식 · 도구 목록을 보이고, 이 조직에 설치하면 그 자리에서 로그인이나 API 키로 연결한다.
 *
 * ⚠ 주소 프레임이 있으면(수파베이스의 프로젝트 ref 등) 설치할 때 그 칸을 채운다. 채운 값은 서버 주소에 한 마디로만 들어간다.
 * ⚠ 서버가 이벤트를 알리면 「배포된 에이전트 실행」를 청한다. 동의 화면은 설치한 앱의 것과 같다(`AppConsent`).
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

/** 설치하기와 연결 더하기가 함께 쓰는 폼. `another` 면 연결 이름을 받아 같은 커넥터의 연결을 하나 더 세운다 */
function Installer({ row, another = false, onInstalled, onClose }: { readonly row: StoreConnectorRow; readonly another?: boolean; readonly onInstalled?: () => void; readonly onClose?: () => void })
{
    const [label, setLabel] = useState("");
    const requested: ReadonlyArray<AppPermission> = row.scan?.events === true ? ["agent.wake"] : [];
    const [values, setValues] = useState<Readonly<Record<string, string>>>({});
    const [chosen, setChosen] = useState<ReadonlySet<AppPermission>>(new Set(requested));
    const [saving, startTransition] = useTransition();
    const [error, setError] = useState<string | null>(null);

    const install = (): void =>
    {
        setError(null);
        startTransition(async () =>
        {
            const sent = await installConnectorAction(row.connector.slug, values, [...chosen], another ? label : undefined);

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            onInstalled?.();
        });
    };

    return (
        <section aria-label={another ? "다른 계정 연결하기" : "설치"} className="flex flex-col gap-4">
            {another
                ? (
                    <Field>
                        <FieldLabel htmlFor="connection-label">연결 이름</FieldLabel>
                        <Input id="connection-label" placeholder="예: 개인 계정" value={label} onChange={(event) => setLabel(event.target.value)} />
                    </Field>
                )
                : null}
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
            {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
            <div className="flex gap-2">
                <Button disabled={saving || (another && label.trim() === "")} onClick={install}>{another ? "연결하기" : "조직에 설치하기"}</Button>
                {onClose === undefined ? null : <Button variant="ghost" disabled={saving} onClick={onClose}>닫기</Button>}
            </div>
        </section>
    );
}

/** 연결 하나의 이름. 「이름 바꾸기」를 누르면 그 자리에서 고친다. 앱 번호는 그대로다 */
function ConnectionName({ appId, name }: { readonly appId: string; readonly name: string })
{
    const [draft, setDraft] = useState<string | null>(null);
    const [saving, startTransition] = useTransition();
    const [error, setError] = useState<string | null>(null);

    const save = (): void =>
    {
        setError(null);
        startTransition(async () =>
        {
            const sent = await renameConnectionAction(appId, draft ?? "");

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            setDraft(null);
        });
    };

    if (draft === null)
    {
        return (
            <div className="flex items-center gap-2">
                <h3 className="font-medium">{name}</h3>
                <Button variant="ghost" size="sm" onClick={() => setDraft(name)}>이름 바꾸기</Button>
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
                <Input aria-label={`${name} 연결 이름`} value={draft} onChange={(event) => setDraft(event.target.value)} className="max-w-xs" autoFocus />
                <Button size="sm" disabled={saving || draft.trim() === ""} onClick={save}>저장하기</Button>
                <Button size="sm" variant="ghost" disabled={saving} onClick={() => setDraft(null)}>닫기</Button>
            </div>
            {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
        </div>
    );
}

function Connections({ row, infos, taken }: { readonly row: StoreConnectorRow; readonly infos: Readonly<Record<string, ConnectionInfo | undefined>>; readonly taken: boolean })
{
    const [adding, setAdding] = useState(false);
    const { connector, connections } = row;
    const many = connections.length > 1;

    return (
        <section aria-label="연결" className="flex flex-col gap-3">
            {connections.map(({ appId, label }) =>
            {
                const name = label ?? connector.name;

                return (
                    <div key={appId} className="flex flex-col gap-2">
                        {many ? <ConnectionName appId={appId} name={name} /> : null}
                        {taken ? null : <AppConnection appId={appId} appName={name} initial={infos[appId]} />}
                    </div>
                );
            })}
            {adding
                ? <Installer row={row} another onInstalled={() => setAdding(false)} onClose={() => setAdding(false)} />
                : <div><Button variant="outline" onClick={() => setAdding(true)}>다른 계정 연결하기</Button></div>}
            <Link href={paths.apps()} className="text-[length:var(--ui-text-sm)] underline-offset-4 hover:underline">설치한 앱에서 보기</Link>
        </section>
    );
}

/**
 * 설치한 커넥터의 연결 자리. 연결이 하나이고 안 붙었거나 끊겼으면 머리 밑에 가운데 버전(`ConnectorStatus`)이 서고, 그 연결의 단추는 버전이 갖는다.
 * 연결이 여럿이면 버전 없이 연결마다의 줄이 그대로 서고, 버전이 있던 때의 `taken` 은 쓰지 않는다(연결이 둘이 되면 버전이 내려가도 그 값이 남는다).
 */
function InstalledConnections({ page }: { readonly page: ConnectorPage })
{
    const { row } = page;
    const [only] = row.connections.length === 1 ? row.connections : [];
    const taken = only !== undefined && panelStateOf(page.connections[only.appId]) !== undefined;

    return (
        <>
            {only === undefined ? null : <ConnectorStatus appId={only.appId} name={only.label ?? row.connector.name} logo={row.connector.logo} info={page.connections[only.appId]} users={page.users} />}
            <Connections row={row} infos={page.connections} taken={taken} />
        </>
    );
}

export function ConnectorDetail({ page }: { readonly page: ConnectorPage | undefined })
{
    if (page === undefined)
    {
        return <ScreenFrame title="커넥터"><ErrorText>커넥터를 찾지 못했어요.</ErrorText></ScreenFrame>;
    }

    const { row } = page;
    const { connector } = row;

    return (
        <ScreenFrame title={connector.name}>
            <div className="-mt-3 flex flex-wrap items-center gap-2 text-[length:var(--ui-text-sm)] text-muted-foreground">
                <LogoTile name={connector.name} src={connector.logo} />
                <span>{connector.category ?? "기타"}</span>
                <span aria-hidden>·</span>
                <span>{authLabel(row.methods)}</span>
                {connector.owner.kind === "platform" ? <Badge variant="outline">기본 제공</Badge> : <Badge variant="outline">내 커넥터</Badge>}
                {row.installed ? <Badge variant="secondary">설치됨</Badge> : null}
            </div>
            {connector.description === undefined ? null : <p>{connector.description}</p>}
            <Card className="gap-3 px-4 py-4">
                <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">연결 주소</span>
                <code className="break-all text-[length:var(--ui-text-sm)]">{connector.url}</code>
                {connector.docsUrl === undefined
                    ? null
                    : <a href={connector.docsUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[length:var(--ui-text-sm)] underline-offset-4 hover:underline">서비스 문서<ExternalLink className="size-3.5" aria-hidden /></a>}
            </Card>
            {row.installed ? <InstalledConnections page={page} /> : <Installer row={row} />}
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
        </ScreenFrame>
    );
}
