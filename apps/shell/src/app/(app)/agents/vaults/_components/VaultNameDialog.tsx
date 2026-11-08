"use client";

import { useEffect, useState } from "react";

import { VAULT_NAME_LIMIT } from "@os-playground/agents";
import { Alert, AlertDescription } from "@os-playground/ui/components/alert";
import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Input } from "@os-playground/ui/components/input";
import { Label } from "@os-playground/ui/components/label";
import { TriangleAlert } from "@os-playground/ui/icons";

import { FieldError } from "@/components/form/FieldError";
import { createVault, renameVault, type VaultRow } from "@/lib/vaultsApi";

/**
 * 금고의 이름을 받는 창. 새로 만들 때(`vault` 없음)와 이름을 바꿀 때가 같은 창이다.
 *
 * ⚠ 만들 때만 「조직 모두에게 공유돼요」를 알린다. 이름을 바꿀 때는 이미 알고 있는 일이다.
 */
export function VaultNameDialog({ vault, open, onOpenChange, onSaved }: {
    readonly vault?: Pick<VaultRow, "id" | "name">;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    readonly onSaved: (vault: VaultRow) => void;
})
{
    const [name, setName] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    useEffect(() =>
    {
        if (open)
        {
            setName(vault?.name ?? "");
            setError(null);
        }
    }, [open, vault?.name]);

    const submit = async (): Promise<void> =>
    {
        setSaving(true);

        const sent = vault === undefined ? await createVault(name) : await renameVault(vault.id, name);

        setSaving(false);

        if (sent.ok)
        {
            onOpenChange(false);
            onSaved(sent.value);
        }
        else
        {
            setError(sent.error);
        }
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <form
                    className="flex flex-col gap-4"
                    onSubmit={(event) =>
                    {
                        event.preventDefault();
                        void submit();
                    }}
                >
                    <DialogHeader>
                        <DialogTitle>{vault === undefined ? "금고 만들기" : "이름 바꾸기"}</DialogTitle>
                        <DialogDescription className="sr-only">금고의 이름을 적어요.</DialogDescription>
                    </DialogHeader>
                    {vault === undefined
                        ? (
                            <Alert variant="destructive">
                                <TriangleAlert aria-hidden />
                                <AlertDescription>금고는 조직 모두에게 공유돼요. 넣은 자격 증명은 조직의 누구나 에이전트 세션에서 쓸 수 있어요.</AlertDescription>
                            </Alert>
                        )
                        : null}
                    <div className="flex flex-col gap-2">
                        <Label htmlFor="vault-name">이름</Label>
                        <Input id="vault-name" placeholder="예: 운영 금고" maxLength={VAULT_NAME_LIMIT} autoFocus value={name} onChange={(event) => { setName(event.target.value); setError(null); }} />
                        {error === null ? null : <FieldError id="vault-name-error">{error}</FieldError>}
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>닫기</Button>
                        <Button type="submit" disabled={saving || name.trim() === ""}>{vault === undefined ? "만들기" : "바꾸기"}</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
