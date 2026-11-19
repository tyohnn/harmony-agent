"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@os-playground/ui/components/alert-dialog";
import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Field, FieldLabel } from "@os-playground/ui/components/field";
import { Input } from "@os-playground/ui/components/input";

import { ErrorText } from "@/components/screen/ErrorText";
import { archiveOrgAppAction } from "@/app/(app)/_lib/orgAppActions";
import { paths } from "@/lib/paths";

/**
 * 조직 앱(2026-11-16)의 「보관」 확인 창. 「앱 만들기」 창은 2026-11-18 에 걷었다(앱은 스토어에서 오고, 사람이 더하는 것은 업로드와 커스텀 커넥터뿐이다).
 *
 * ⚠ 보관은 Server Action 이다(`orgAppActions.ts`). 목록에서 보관하면 서버가 다시 그린다.
 */
/**
 * 조직 앱 보관의 확인 창. `onArchived` 를 주면 성공한 뒤 그것을 호출하고 화면을 다시 그리지 않는다(앱의 페이지에서 보관하고 다른 화면으로 옮겨 갈 때).
 * 주지 않으면 성공한 뒤 지금 화면을 다시 그린다(목록)
 */
export function ArchiveOrgAppDialog({ target, onClose, onArchived }: { readonly target: { readonly id: string; readonly name: string } | null; readonly onClose: () => void; readonly onArchived?: () => void })
{
    const [error, setError] = useState<string | null>(null);
    const [, startTransition] = useTransition();

    const archive = (id: string): void =>
    {
        setError(null);
        startTransition(async () =>
        {
            const sent = await archiveOrgAppAction(id, onArchived !== undefined);

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            onArchived?.();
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
                            보관하기
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
