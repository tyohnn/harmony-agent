"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@os-playground/ui/components/alert-dialog";
import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Field, FieldLabel } from "@os-playground/ui/components/field";
import { Input } from "@os-playground/ui/components/input";

import { ErrorText } from "@/components/screen/ErrorText";
import { archiveOrgAppAction, createOrgAppAction } from "@/app/(app)/_lib/orgAppActions";
import { paths } from "@/lib/paths";

/**
 * 조직 앱(2026-11-16)의 창 둘: 「앱 만들기」(이름 하나를 받아 만들고 그 앱의 페이지로 간다)와 「보관」 확인.
 *
 * ⚠ 만들기 · 보관은 Server Action 이다(`orgAppActions.ts`). 만들면 다시 그리지 않고 옮겨 가고, 목록에서 보관하면 서버가 다시 그린다.
 */
export function CreateOrgAppDialog({ open, onOpenChange }: { readonly open: boolean; readonly onOpenChange: (open: boolean) => void })
{
    const router = useRouter();
    const [name, setName] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [saving, startTransition] = useTransition();

    const close = (next: boolean): void =>
    {
        if (!next)
        {
            setName("");
            setError(null);
        }

        onOpenChange(next);
    };

    const create = (): void =>
    {
        setError(null);
        startTransition(async () =>
        {
            const sent = await createOrgAppAction(name.trim());

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            close(false);
            router.push(paths.orgApp(sent.value.id));
        });
    };

    return (
        <Dialog open={open} onOpenChange={close}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader><DialogTitle>앱 만들기</DialogTitle></DialogHeader>
                <form
                    className="flex flex-col gap-4"
                    onSubmit={(event) =>
                    {
                        event.preventDefault();
                        create();
                    }}
                >
                    <Field>
                        <FieldLabel htmlFor="org-app-name">앱 이름</FieldLabel>
                        <Input id="org-app-name" value={name} maxLength={40} placeholder="예: 주간 브리핑" onChange={(event) => setName(event.target.value)} />
                    </Field>
                    {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={() => close(false)}>닫기</Button>
                        <Button type="submit" disabled={saving || name.trim() === ""}>만들기</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

/** 조직 앱 보관의 확인 창. `leaving` 이면 성공한 뒤 「앱」으로 옮겨 간다(앱의 페이지에서 보관할 때) */
export function ArchiveOrgAppDialog({ target, onClose, leaving = false }: { readonly target: { readonly id: string; readonly name: string } | null; readonly onClose: () => void; readonly leaving?: boolean })
{
    const router = useRouter();
    const [error, setError] = useState<string | null>(null);
    const [, startTransition] = useTransition();

    const archive = (id: string): void =>
    {
        setError(null);
        startTransition(async () =>
        {
            const sent = await archiveOrgAppAction(id, leaving);

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            if (leaving)
            {
                router.push(paths.apps());
            }
        });
    };

    return (
        <>
            {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
            <AlertDialog open={target !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{`「${target?.name ?? ""}」 앱을 보관할까요?`}</AlertDialogTitle>
                        <AlertDialogDescription>앱에 든 스킬도 함께 보관해요. 에이전트가 더는 이 앱을 쓰지 못하고, 되돌릴 수 없어요.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>닫기</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            onClick={() =>
                            {
                                const chosen = target;

                                onClose();

                                if (chosen !== null)
                                {
                                    archive(chosen.id);
                                }
                            }}
                        >
                            보관
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
