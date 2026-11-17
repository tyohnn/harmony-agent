"use client";

import { useState, useTransition } from "react";

import { consentItems, type AppPermission } from "@os-playground/apps";
import { FormSheet } from "@os-playground/blocks/form-sheet";
import { Field, FieldDescription, FieldLabel } from "@os-playground/ui/components/field";
import { Input } from "@os-playground/ui/components/input";

import { installConnectorAction } from "@/app/(app)/_lib/connectionActions";
import { AppConsent, toggled } from "@/components/apps/AppConsent";
import { ErrorText } from "@/components/screen/ErrorText";
import type { StoreConnectorRow } from "@/lib/store";

/**
 * 설치하기와 「다른 계정 연결하기」가 함께 쓰는 오른쪽 시트. 주소 변수 칸(수파베이스의 프로젝트 ref 등) · 동의 항목 · 설치 버튼이다.
 * `another` 면 연결 이름을 받아 같은 커넥터의 연결을 하나 더 세운다(앱 번호는 커널이 짓는다).
 *
 * ⚠ 주소 프레임에 채운 값은 서버 주소에 한 마디로만 들어간다. 서버가 이벤트를 알리면 「배포 실행」 동의를 청한다(`AppConsent`).
 * ⚠ 성공하면 시트가 닫히고, 서버가 화면을 다시 그리며 헤더가 「연결하기」로 바뀐다(`installConnectorAction`).
 * ⚠ 닫았다 열면 칸이 처음으로 돌아가도록 열려 있을 때만 폼을 세운다(`ConnectorInstallForm`).
 */
export function ConnectorInstallSheet({ row, another, open, onOpenChange }: {
    readonly row: StoreConnectorRow;
    readonly another: boolean;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
})
{
    return open ? <ConnectorInstallForm row={row} another={another} onOpenChange={onOpenChange} /> : null;
}

function ConnectorInstallForm({ row, another, onOpenChange }: { readonly row: StoreConnectorRow; readonly another: boolean; readonly onOpenChange: (open: boolean) => void })
{
    const requested: ReadonlyArray<AppPermission> = row.scan?.events === true ? ["agent.wake"] : [];
    const [label, setLabel] = useState("");
    const [values, setValues] = useState<Readonly<Record<string, string>>>({});
    const [chosen, setChosen] = useState<ReadonlySet<AppPermission>>(new Set(requested));
    const [saving, startTransition] = useTransition();
    const [error, setError] = useState<string | null>(null);

    const submit = (): void =>
    {
        if (another && label.trim() === "")
        {
            setError("연결 이름을 적어 주세요.");

            return;
        }

        setError(null);
        startTransition(async () =>
        {
            const sent = await installConnectorAction(row.connector.slug, values, [...chosen], another ? label : undefined);

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            onOpenChange(false);
        });
    };

    return (
        <FormSheet
            open
            onOpenChange={onOpenChange}
            title={another ? `다른 ${row.connector.name} 계정 연결하기` : `${row.connector.name} 설치하기`}
            description={another ? "같은 커넥터에 계정을 하나 더 연결해요." : "이 조직의 에이전트가 쓸 수 있게 설치해요."}
            submitting={saving}
            onSubmit={submit}
            labels={{ submit: another ? "연결하기" : "조직에 설치하기" }}
        >
            <section aria-label={another ? "다른 계정 연결하기" : "설치"} className="flex flex-col gap-4 py-2">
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
            </section>
        </FormSheet>
    );
}
