"use client";

import { useOptimistic, useState, useTransition } from "react";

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
import { Card } from "@os-playground/ui/components/card";
import { Switch } from "@os-playground/ui/components/switch";

import { ErrorText } from "@/components/screen/ErrorText";
import { saveSharePolicyAction } from "@/app/(app)/_lib/orgActions";
import type { SharePolicy } from "@/lib/orgApi";

/**
 * 구성원 화면 아래의 조직 설정(2026-11-11, 7단계). 지금은 「공개 링크 허용」 하나이고 조직 소유자에게만 선다.
 *
 * ⚠ 끄면 그 조직의 모든 공개 링크가 그 즉시 닫히고, 다시 켜도 옛 링크는 살아나지 않는다. 그래서 끌 때만 확인 다이얼로그를 거친다.
 * ⚠ 값은 구성원 화면과 함께 서버가 읽어 넘기고(`loadMembers`), 바꾸기는 Server Action 이다. 먼저 새 값으로 그리고 끝나면 서버가 다시 그린 값으로 맞춘다.
 */
export const SHARE_POLICY_LABELS = {
    heading: "조직 설정",
    publicLinks: "공개 링크 허용",
    publicLinksBody: "구성원이 공유한 앱 화면을 로그인 없이 볼 수 있는 링크를 만들 수 있어요.",
    confirmTitle: "공개 링크를 끌까요?",
    confirmBody: "이 조직의 공개 링크가 모두 닫혀요. 다시 허용해도 지금 링크는 열리지 않아요.",
    cancel: "닫기",
    confirm: "끄기",
} as const;

const LABELS = SHARE_POLICY_LABELS;

export function SharePolicySection({ policy: served }: { readonly policy: SharePolicy | undefined })
{
    const [policy, setPolicy] = useOptimistic(served, (current: SharePolicy | undefined, publicLinks: boolean) => (current === undefined ? current : { ...current, publicLinks }));
    const [asking, setAsking] = useState(false);
    const [saving, startTransition] = useTransition();
    const [error, setError] = useState<string | null>(null);

    if (policy === undefined || !policy.canChange)
    {
        return null;
    }

    const save = (publicLinks: boolean): void =>
    {
        setError(null);
        startTransition(async () =>
        {
            setPolicy(publicLinks);

            const sent = await saveSharePolicyAction(publicLinks);

            setError(sent.ok ? null : sent.error);
        });
    };

    return (
        <section aria-label={LABELS.heading} className="flex flex-col gap-2">
            <h2 className="font-medium">{LABELS.heading}</h2>
            <Card className="flex flex-col gap-2 p-4">
                <div className="flex items-center gap-3">
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="font-medium">{LABELS.publicLinks}</span>
                        <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">{LABELS.publicLinksBody}</span>
                    </span>
                    <Switch
                        aria-label={LABELS.publicLinks}
                        checked={policy.publicLinks}
                        disabled={saving}
                        onCheckedChange={(on) => (on ? save(true) : setAsking(true))}
                    />
                </div>
                {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
            </Card>
            <AlertDialog open={asking} onOpenChange={setAsking}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{LABELS.confirmTitle}</AlertDialogTitle>
                        <AlertDialogDescription>{LABELS.confirmBody}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{LABELS.cancel}</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            onClick={() =>
                            {
                                setAsking(false);
                                save(false);
                            }}
                        >
                            {LABELS.confirm}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </section>
    );
}
