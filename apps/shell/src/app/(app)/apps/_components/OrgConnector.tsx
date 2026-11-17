"use client";

import { useState, useTransition } from "react";

import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Field, FieldDescription, FieldLabel } from "@os-playground/ui/components/field";
import { Input } from "@os-playground/ui/components/input";
import { cn } from "@os-playground/ui/lib/utils";

import { AppConnection } from "@/components/apps/AppConnection";
import type { ConnectionInfo } from "@/components/apps/connection";
import type { ConnectionRow } from "@/components/apps/connectionRows";
import { LogoTile } from "@/components/apps/LogoTile";
import { ErrorText } from "@/components/screen/ErrorText";
import { attachConnectorAction } from "@/app/(app)/_lib/orgAppActions";
import type { OrgAppDetail } from "@/lib/orgAppsApi";
import type { StoreConnectorRow } from "@/lib/store";

import { connectorDetail, hostOf } from "./appMeta";
import { ConnectionStates } from "./detail/Connections";
import { ConnectorSection } from "./detail/DetailSections";

/**
 * 조직 앱 페이지의 커넥터 칸(2026-11-16, 2026-11-17 에 상세의 「커넥터」 카드로 옮겼다). 앱 하나에 커넥터는 하나까지이고 조직 소유자만 잇는다(`attachConnectorVerdict`).
 *
 * ⚠ 이었으면 그 커넥터와 조직 전체 연결이 서고(다른 앱의 줄과 같은 `AppConnection`), 잇지 않았으면 소유자에게만 「커넥터 잇기」가 선다.
 * ⚠ 잇기는 Server Action 이고 끝나면 서버가 페이지를 다시 그린다. 커넥터가 바라는 권한은 모두 허용한다(커널의 기본값).
 */
function AttachDialog({ appId, connectors, open, onOpenChange }: { readonly appId: string; readonly connectors: ReadonlyArray<StoreConnectorRow>; readonly open: boolean; readonly onOpenChange: (open: boolean) => void })
{
    const [chosen, setChosen] = useState<StoreConnectorRow | null>(null);
    const [values, setValues] = useState<Readonly<Record<string, string>>>({});
    const [error, setError] = useState<string | null>(null);
    const [saving, startTransition] = useTransition();

    const close = (next: boolean): void =>
    {
        if (!next)
        {
            setChosen(null);
            setValues({});
            setError(null);
        }

        onOpenChange(next);
    };

    const attach = (): void =>
    {
        if (chosen === null)
        {
            return;
        }

        setError(null);
        startTransition(async () =>
        {
            const sent = await attachConnectorAction(appId, chosen.connector.slug, values);

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            close(false);
        });
    };

    return (
        <Dialog open={open} onOpenChange={close}>
            <DialogContent className="max-h-[calc(100dvh-4rem)] overflow-y-auto sm:max-w-lg">
                <DialogHeader><DialogTitle>커넥터 연결</DialogTitle></DialogHeader>
                <ul aria-label="커넥터" className="flex flex-col gap-1">
                    {connectors.map((row) => (
                        <li key={row.connector.id}>
                            <button
                                type="button"
                                aria-pressed={chosen?.connector.id === row.connector.id}
                                className={cn("flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-muted/50 aria-pressed:bg-muted")}
                                onClick={() =>
                                {
                                    setChosen(row);
                                    setValues({});
                                }}
                            >
                                <LogoTile name={row.connector.name} src={row.connector.logo} />
                                <span className="flex min-w-0 flex-col">
                                    <span className="font-medium">{row.connector.name}</span>
                                    {row.connector.description === undefined ? null : <span className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{row.connector.description}</span>}
                                </span>
                            </button>
                        </li>
                    ))}
                </ul>
                {(chosen?.connector.variables ?? []).map((variable) => (
                    <Field key={variable.name}>
                        <FieldLabel htmlFor={`attach-${variable.name}`}>{variable.label}{variable.required ? "" : " (선택)"}</FieldLabel>
                        <Input id={`attach-${variable.name}`} value={values[variable.name] ?? ""} onChange={(event) => setValues({ ...values, [variable.name]: event.target.value })} />
                        {variable.description === undefined ? null : <FieldDescription>{variable.description}</FieldDescription>}
                    </Field>
                ))}
                {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
                <DialogFooter>
                    <Button variant="ghost" onClick={() => close(false)}>닫기</Button>
                    <Button disabled={saving || chosen === null} onClick={attach}>연결하기</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

/**
 * 조직 앱 상세 본문 칸의 「커넥터」. 이었으면 그 커넥터의 줄(조직 전체 연결)이, 잇지 않았으면 빈 한 줄과 소유자에게만 「커넥터 연결하기」가 선다.
 */
export function OrgConnector({ detail, connection, connectors, mine }: { readonly detail: OrgAppDetail; readonly connection: ConnectionInfo | undefined; readonly connectors: ReadonlyArray<StoreConnectorRow> | undefined; readonly mine: ConnectionRow | undefined })
{
    const [attaching, setAttaching] = useState(false);
    const attached = connectors?.find((row) => row.connector.id === detail.connectorId);

    if (detail.connected)
    {
        const name = attached?.connector.name ?? "커넥터";
        const host = attached === undefined ? undefined : hostOf(attached.connector.url);

        return (
            <ConnectorSection
                rows={[{
                    key: detail.id,
                    name,
                    logo: attached?.connector.logo,
                    state: <span data-app={detail.id}><AppConnection appId={detail.id} appName={detail.name} initial={connection} label="조직 전체" /></span>,
                    detail: (
                        <div className="flex flex-col gap-2">
                            {host === undefined ? null : <span>{connectorDetail(connection, host)}</span>}
                            <ConnectionStates appId={detail.id} appName={detail.name} org={connection} mine={mine} />
                        </div>
                    ),
                }]}
            />
        );
    }

    const empty = detail.archived
        ? null
        : !detail.canAttach
            ? <p className="text-muted-foreground">커넥터는 조직 소유자만 연결할 수 있어요.</p>
            : connectors === undefined
                ? <ErrorText size="sm">커넥터 목록을 읽지 못했어요. 새로고침해 주세요.</ErrorText>
                : (
                    <>
                        <Button variant="outline" onClick={() => setAttaching(true)}>커넥터 연결하기</Button>
                        <AttachDialog appId={detail.id} connectors={connectors} open={attaching} onOpenChange={setAttaching} />
                    </>
                );

    return <ConnectorSection rows={[]} empty={empty} />;
}
