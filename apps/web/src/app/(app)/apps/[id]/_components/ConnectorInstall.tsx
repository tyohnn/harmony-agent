"use client";

import { useState, useTransition } from "react";

import { consentItems, type AppPermission } from "@os-playground/apps";
import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Field, FieldDescription, FieldLabel } from "@os-playground/ui/components/field";
import { Input } from "@os-playground/ui/components/input";

import { AppConsent, toggled } from "@/components/apps/AppConsent";
import { ErrorText } from "@/components/screen/ErrorText";
import { installConnectorAction, renameConnectionAction } from "@/app/(app)/_lib/connectionActions";
import type { StoreConnectorRow } from "@/lib/store";
import { startConnection } from "@/components/apps/AppConnection";

import { connectsOnAdd } from "../_lib/appDetail";

/**
 * 커넥터를 조직에 추가하는 길(7c-1, 2026-11-17 에 머리의 「추가」 창으로 옮겼다). 주소 프레임의 칸(수파베이스의 프로젝트 ref 등)과 「에이전트 실행」 동의를 받는다.
 * 같은 창이 줄 `···` 의 「다른 계정 연결」도 맡는다(연결 이름을 더 받아 같은 커넥터의 연결을 하나 더 세운다, 앱 번호는 커널이 짓는다).
 *
 * ⚠ 채운 값은 서버 주소에 한 마디로만 들어간다. 받을 칸이 없으면 창 없이 곧바로 추가한다(`needsForm`).
 * ⚠ 추가 · 이름 바꾸기는 Server Action 이고 끝나면 서버가 다시 그린다.
 */
const requestedOf = (row: StoreConnectorRow): ReadonlyArray<AppPermission> => (row.scan?.events === true ? ["agent.wake"] : []);

/** 추가할 때 받을 칸(주소 프레임의 변수 · 동의)이 있는가 */
export const needsForm = (row: StoreConnectorRow): boolean => (row.connector.variables ?? []).length > 0 || requestedOf(row).length > 0;

/** 설치 창구의 답에서 커널이 지은 앱 번호를 읽는다 */
const appIdOf = (value: unknown): string | undefined =>
    typeof value === "object" && value !== null && "appId" in value && typeof value.appId === "string" ? value.appId : undefined;

/**
 * 추가 · 다른 계정 연결을 마친 뒤. 로그인으로 잇는 커넥터면 곧바로 인가 화면으로 가고(`connectsOnAdd`), 아니면 창을 닫고 줄의 「연결하기」에 맡긴다.
 * 인가를 시작하지 못하면 그 자리에 머문다(앱은 이미 추가됐다).
 */
export const afterAdd = (row: StoreConnectorRow, appId: string): void =>
{
    if (connectsOnAdd(row.methods))
    {
        void startConnection(appId);
    }
};

export function useInstaller(row: StoreConnectorRow)
{
    const requested = requestedOf(row);
    const [values, setValues] = useState<Readonly<Record<string, string>>>({});
    const [chosen, setChosen] = useState<ReadonlySet<AppPermission>>(new Set(requested));
    const [saving, startTransition] = useTransition();
    const [error, setError] = useState<string | null>(null);

    const install = (label?: string, onInstalled?: (appId: string) => void): void =>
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

            onInstalled?.(appIdOf(sent.value) ?? row.connector.slug);
        });
    };

    return { requested, values, setValues, chosen, setChosen, saving, error, install };
}

type Installer = ReturnType<typeof useInstaller>;

function InstallFields({ row, installer }: { readonly row: StoreConnectorRow; readonly installer: Installer })
{
    const { requested, values, setValues, chosen, setChosen, saving } = installer;

    return (
        <>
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
        </>
    );
}

/** 「추가」 · 「다른 계정 연결」의 창. `another` 면 연결 이름을 받아 같은 커넥터의 연결을 하나 더 세운다 */
export function ConnectorAddDialog({ row, another = false, open, onOpenChange }: { readonly row: StoreConnectorRow; readonly another?: boolean; readonly open: boolean; readonly onOpenChange: (open: boolean) => void })
{
    const installer = useInstaller(row);
    const [label, setLabel] = useState("");
    const close = (): void =>
    {
        setLabel("");
        onOpenChange(false);
    };

    return (
        <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
            <DialogContent className="max-h-[calc(100dvh-4rem)] overflow-y-auto sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>{another ? "다른 계정 연결" : `${row.connector.name} 추가`}</DialogTitle>
                </DialogHeader>
                <form
                    className="flex flex-col gap-4"
                    onSubmit={(event) =>
                    {
                        event.preventDefault();
                        installer.install(another ? label.trim() : undefined, (appId) =>
                        {
                            close();
                            afterAdd(row, appId);
                        });
                    }}
                >
                    {another
                        ? (
                            <Field>
                                <FieldLabel htmlFor="connection-label">연결 이름</FieldLabel>
                                <Input id="connection-label" placeholder="예: 개인 계정" value={label} onChange={(event) => setLabel(event.target.value)} />
                            </Field>
                        )
                        : null}
                    <InstallFields row={row} installer={installer} />
                    {installer.error === null ? null : <ErrorText size="sm">{installer.error}</ErrorText>}
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={close}>닫기</Button>
                        <Button type="submit" disabled={installer.saving || (another && label.trim() === "")}>{another ? "연결하기" : "추가"}</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

/** 연결 하나의 이름 고치기. 줄의 `···` › 「이름 바꾸기」로 펼친 자리에 선다. 앱 번호는 그대로다 */
export function RenameConnection({ appId, name, onDone }: { readonly appId: string; readonly name: string; readonly onDone: () => void })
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
