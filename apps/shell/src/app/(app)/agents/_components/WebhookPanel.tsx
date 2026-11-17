"use client";

import { useEffect, useState, useTransition, type ReactNode } from "react";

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
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";
import { Copy, Eye, RefreshCw } from "@os-playground/ui/icons";

import type { DeploymentRow } from "@/lib/agentsApi";
import { paths } from "@/lib/paths";
import { ErrorText } from "@/components/screen/ErrorText";

import { deploymentSecretAction, setHookTargetAction } from "../../_lib/deploymentActions";

/**
 * 배포 카드의 「웹훅」. 이 배포를 실행하는 주소, 서명 비밀(보기 · 다시 만들기), 웹훅이 오면 할 일(새 세션 · 마지막 세션 잇기).
 *
 * ⚠ 비밀은 「비밀 보기」를 누를 때만 읽는다. 없으면 그때 만든다. 다시 만들면 앞의 비밀로 서명한 요청을 받지 않으므로 확인 다이얼로그를 연다.
 * ⚠ 비밀 읽기와 「웹훅이 오면」은 Server Action 이다. 「웹훅이 오면」은 끝나면 서버가 다시 그린다.
 * ⚠ 주소의 origin 은 그린 뒤에 읽는다. 서버가 그린 문구와 어긋나지 않게 하려는 것이다.
 */
function Row({ label, children }: { readonly label: string; readonly children: ReactNode })
{
    return (
        <div className="grid items-center gap-2 sm:grid-cols-[7rem_minmax(0,1fr)]">
            <span className="text-muted-foreground">{label}</span>
            <div className="flex min-w-0 items-center gap-1">{children}</div>
        </div>
    );
}

const copy = (text: string): void =>
{
    void navigator.clipboard?.writeText(text).catch(() => undefined);
};

export function WebhookPanel({ deployment }: { readonly deployment: DeploymentRow })
{
    const [origin, setOrigin] = useState("");
    const [secret, setSecret] = useState<string | null>(null);
    const [rotating, setRotating] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [busy, startTransition] = useTransition();
    const url = `${origin}${paths.deploymentHooksApi(deployment.id)}`;
    const archived = deployment.status === "archived";

    useEffect(() =>
    {
        setOrigin(window.location.origin);
    }, []);

    const reveal = (rotate: boolean): void =>
    {
        setError(null);
        startTransition(async () =>
        {
            const sent = await deploymentSecretAction(deployment.id, rotate);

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

    const chooseHookTarget = (hookTarget: DeploymentRow["hookTarget"]): void =>
    {
        setError(null);
        startTransition(async () =>
        {
            const sent = await setHookTargetAction(deployment.id, hookTarget);

            if (!sent.ok)
            {
                setError("바꾸지 못했어요. 다시 해 주세요.");
            }
        });
    };

    return (
        <div data-slot="webhook" className="flex flex-col gap-3 rounded-md bg-muted/40 p-3 text-[length:var(--ui-text-sm)]">
            <Row label="주소">
                <code aria-label="웹훅 주소" className="min-w-0 truncate font-mono">{url}</code>
                <Button variant="ghost" size="icon-sm" aria-label="주소 복사" title="주소 복사" onClick={() => copy(url)}><Copy aria-hidden /></Button>
            </Row>
            <Row label="서명 비밀">
                {secret === null
                    ? (
                        <>
                            <code className="font-mono text-muted-foreground">whsec_••••••••</code>
                            <Button variant="outline" size="sm" className="ml-1" disabled={busy} onClick={() => reveal(false)}><Eye data-icon="inline-start" aria-hidden />비밀 보기</Button>
                        </>
                    )
                    : (
                        <>
                            <code aria-label="웹훅 비밀" className="min-w-0 truncate font-mono">{secret}</code>
                            <Button variant="ghost" size="icon-sm" aria-label="비밀 복사" title="비밀 복사" onClick={() => copy(secret)}><Copy aria-hidden /></Button>
                            <Button variant="outline" size="sm" className="ml-1" disabled={archived} onClick={() => setRotating(true)}><RefreshCw data-icon="inline-start" aria-hidden />다시 만들기</Button>
                        </>
                    )}
            </Row>
            <Row label="웹훅이 오면">
                <NativeSelect
                    aria-label="웹훅이 오면"
                    value={deployment.hookTarget}
                    disabled={archived || busy}
                    onChange={(event) => chooseHookTarget(event.target.value === "latest_session" ? "latest_session" : "new_session")}
                >
                    <NativeSelectOption value="new_session">새 세션 열기</NativeSelectOption>
                    <NativeSelectOption value="latest_session">마지막 세션에 이어 말하기</NativeSelectOption>
                </NativeSelect>
            </Row>
            <p className="text-muted-foreground">
                Standard Webhooks 서명(<code className="font-mono">webhook-id</code> · <code className="font-mono">webhook-timestamp</code> · <code className="font-mono">webhook-signature</code>)을 붙여 POST 로 보내 주세요.
                본문에 <code className="font-mono">message</code> 가 있으면 그 말을, 없으면 초기 메시지를 보내고 본문은 파일로 붙여요.
            </p>
            {error === null ? null : <ErrorText>{error}</ErrorText>}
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
