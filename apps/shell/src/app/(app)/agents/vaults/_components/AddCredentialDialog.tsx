"use client";

import { useEffect, useState } from "react";

import { CREDENTIAL_TYPE_LABEL, CREDENTIAL_TYPES, type CredentialIssue, type CredentialType } from "@os-playground/agents";
import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Label } from "@os-playground/ui/components/label";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";
import { toast } from "@os-playground/ui/components/toast";

import { FieldError } from "@/components/form/FieldError";
import { addCredential, listMcpServers, type McpServer } from "@/lib/vaultsApi";

import { blankForm, ready, toDraft, type CredentialForm } from "./credentialForm";
import { EnvFields, NameField, ServerField, TokenField } from "./CredentialFields";

/**
 * 「자격 증명 넣기」 창. 종류 셋(MCP OAuth · Bearer 토큰 · 환경 변수)마다 칸이 다르다.
 *
 * ⚠ 값은 이 창의 상태에만 있다가 보낼 때 나가고, 닫으면 지운다. 서버는 봉인해 두고 어떤 답에도 돌려주지 않는다.
 * ⚠ 같은 창이 금고를 만든 직후의 「첫 자격 증명 넣기」(`first`)로도 선다. 그때만 닫는 단추가 「나중에 하기」다.
 * ⚠ MCP OAuth 는 아직 연결을 시작하지 못해 「연결 전」으로 담는다(`docs/decisions/2026-11-08-자격-증명-금고.md`).
 */
export function AddCredentialDialog({ vaultId, vaultName, open, first = false, onOpenChange, onAdded }: {
    readonly vaultId: string;
    readonly vaultName: string;
    readonly open: boolean;
    readonly first?: boolean;
    readonly onOpenChange: (open: boolean) => void;
    readonly onAdded: () => void;
})
{
    const [form, setForm] = useState<CredentialForm>(blankForm());
    const [issues, setIssues] = useState<ReadonlyArray<CredentialIssue>>([]);
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [servers, setServers] = useState<ReadonlyArray<McpServer>>([]);

    useEffect(() =>
    {
        if (open)
        {
            void listMcpServers().then(setServers);
        }
        else
        {
            setForm(blankForm());
            setIssues([]);
            setError(null);
        }
    }, [open]);

    const change = (patch: Partial<CredentialForm>): void =>
    {
        setForm((current) => ({ ...current, ...patch }));
        setIssues([]);
        setError(null);
    };

    const submit = async (): Promise<void> =>
    {
        setSaving(true);

        const saved = await addCredential(vaultId, toDraft(form));

        setSaving(false);

        if (saved.kind === "saved")
        {
            toast.add({ title: saved.credential.type === "mcp_oauth" ? "연결 전 상태로 넣었어요" : "자격 증명을 넣었어요", type: "success" });
            onOpenChange(false);
            onAdded();
        }
        else if (saved.kind === "invalid")
        {
            setIssues(saved.issues);
        }
        else
        {
            setError(saved.error);
        }
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <form
                    className="flex max-h-[80vh] flex-col gap-4 overflow-y-auto"
                    onSubmit={(event) =>
                    {
                        event.preventDefault();
                        void submit();
                    }}
                >
                    <DialogHeader>
                        <DialogTitle>{first ? "첫 자격 증명 넣기" : "자격 증명 넣기"}</DialogTitle>
                        <DialogDescription>{first ? `${vaultName} 금고를 만들었어요. 에이전트가 쓸 자격 증명을 넣어 보세요.` : `${vaultName} 금고에 넣어요.`}</DialogDescription>
                    </DialogHeader>
                    <NameField form={form} issues={issues} onChange={change} />
                    <div className="flex flex-col gap-2">
                        <Label htmlFor="credential-type">종류</Label>
                        <NativeSelect id="credential-type" value={form.type} onChange={(event) => change({ ...blankForm(CREDENTIAL_TYPES.find((type) => type === event.target.value) ?? "mcp_oauth"), name: form.name })}>
                            {CREDENTIAL_TYPES.map((type: CredentialType) => <NativeSelectOption key={type} value={type}>{CREDENTIAL_TYPE_LABEL[type]}</NativeSelectOption>)}
                        </NativeSelect>
                    </div>
                    {form.type === "env_var" ? <EnvFields form={form} issues={issues} onChange={change} /> : <ServerField form={form} servers={servers} issues={issues} onChange={change} />}
                    {form.type === "bearer" ? <TokenField form={form} issues={issues} onChange={change} /> : null}
                    {error === null ? null : <FieldError id="credential-error">{error}</FieldError>}
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>{first ? "나중에 하기" : "닫기"}</Button>
                        <Button type="submit" disabled={saving || !ready(form)}>{form.type === "mcp_oauth" ? "연결" : "넣기"}</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
