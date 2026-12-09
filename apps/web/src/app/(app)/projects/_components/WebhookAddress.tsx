"use client";

import { useEffect, useState, useTransition } from "react";

import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@os-playground/ui/components/alert-dialog";
import { Button } from "@os-playground/ui/components/button";
import { Copy, Eye, RefreshCw } from "@os-playground/ui/icons";

import { triggerSecretAction } from "@/app/(app)/_lib/projectActions";
import { ErrorText } from "@/components/screen/ErrorText";
import { paths } from "@/lib/paths";
import type { TriggerRow } from "@/lib/triggersApi";

/**
 * 웹훅 트리거의 주소와 서명 비밀(2026-11-18). 「예정됨」 탭 상세의 「트리거」 칸에 선다.
 *
 * ⚠ 비밀은 「비밀 보기」를 누를 때만 읽는다. 없으면 그때 만든다. 다시 만들면 앞의 비밀로 서명한 요청을 받지 않으므로 확인 창을 띄운다.
 * ⚠ 주소의 origin 은 그린 뒤에 읽는다. 서버가 그린 글과 어긋나지 않게 하려는 것이다.
 */
const copy = (text: string): void =>
{
    void navigator.clipboard?.writeText(text).catch(() => undefined);
};

export function WebhookAddress({ trigger, editable }: { readonly trigger: TriggerRow; readonly editable: boolean })
{
    const [origin, setOrigin] = useState("");
    const [secret, setSecret] = useState<string | null>(null);
    const [rotating, setRotating] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [busy, startTransition] = useTransition();
    const url = `${origin}${paths.triggerHooksApi(trigger.id)}`;

    useEffect(() =>
    {
        setOrigin(window.location.origin);
    }, []);

    const reveal = (rotate: boolean): void =>
    {
        setError(null);
        startTransition(async () =>
        {
            const sent = await triggerSecretAction(trigger.projectId, trigger.id, rotate);

            if (sent.ok)
            {
                setSecret(sent.value.secret);
            }
            else
            {
                setError("비밀을 읽지 못했어요. 다시 해 주세요.");
            }
        });
    };

    return (
        <div className="flex flex-col gap-1.5">
            <div className="flex min-w-0 items-center gap-1">
                <code aria-label={`${trigger.agentName} 웹훅 주소`} className="min-w-0 truncate font-mono text-[length:var(--ui-text-xs)]">{url}</code>
                <Button type="button" variant="ghost" size="icon-sm" aria-label="주소 복사" title="주소 복사" onClick={() => copy(url)}><Copy aria-hidden /></Button>
            </div>
            {editable
                ? (
                    <div className="flex min-w-0 items-center gap-1">
                        {secret === null
                            ? (
                                <>
                                    <code className="font-mono text-[length:var(--ui-text-xs)] text-muted-foreground">whsec_••••••••</code>
                                    <Button type="button" variant="outline" size="sm" className="ml-1" disabled={busy} onClick={() => reveal(false)}><Eye data-icon="inline-start" aria-hidden />비밀 보기</Button>
                                </>
                            )
                            : (
                                <>
                                    <code aria-label={`${trigger.agentName} 웹훅 비밀`} className="min-w-0 truncate font-mono text-[length:var(--ui-text-xs)]">{secret}</code>
                                    <Button type="button" variant="ghost" size="icon-sm" aria-label="비밀 복사" title="비밀 복사" onClick={() => copy(secret)}><Copy aria-hidden /></Button>
                                    <Button type="button" variant="outline" size="sm" className="ml-1" onClick={() => setRotating(true)}><RefreshCw data-icon="inline-start" aria-hidden />다시 만들기</Button>
                                </>
                            )}
                    </div>
                )
                : null}
            {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
            <AlertDialog open={rotating} onOpenChange={setRotating}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>비밀을 다시 만들까요?</AlertDialogTitle>
                        <AlertDialogDescription>지금 비밀로 서명한 요청은 더 받지 않아요. 보내는 곳에 새 비밀을 넣어 주세요.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>닫기</AlertDialogCancel>
                        <AlertDialogAction onClick={() => reveal(true)}>다시 만들기</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
