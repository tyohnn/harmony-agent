"use client";

import { useEffect, useState } from "react";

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
import { fetchSharePolicy, saveSharePolicy, type SharePolicy } from "@/lib/orgApi";

/**
 * 구성원 화면 아래의 조직 설정(2026-11-11, 7단계). 지금은 「공개 링크 허용」 하나이고 조직 소유자에게만 선다.
 *
 * ⚠ 끄면 그 조직의 모든 공개 링크가 그 자리에서 닫히고, 다시 켜도 옛 링크는 살아나지 않는다. 그래서 끌 때만 확인 창을 거친다.
 * ⚠ 맨 아래에 서므로 소유자의 화면에서 늦게 서도 위의 목록을 밀지 않는다.
 */
export const SHARE_POLICY_LABELS = {
    heading: "조직 설정",
    publicLinks: "공개 링크 허용",
    publicLinksBody: "켜 두면 구성원이 공유한 앱 화면에 로그인 없이 여는 링크를 만들 수 있어요.",
    confirmTitle: "공개 링크를 막을까요?",
    confirmBody: "이 조직의 공개 링크가 모두 바로 닫혀요. 다시 허용해도 지금 링크는 열리지 않아요.",
    cancel: "닫기",
    confirm: "막기",
} as const;

const LABELS = SHARE_POLICY_LABELS;

export function SharePolicySection()
{
    const [policy, setPolicy] = useState<SharePolicy | undefined>(undefined);
    const [asking, setAsking] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() =>
    {
        void fetchSharePolicy().then((sent) =>
        {
            if (sent.ok)
            {
                setPolicy(sent.value);
            }
        });
    }, []);

    if (policy === undefined || !policy.canChange)
    {
        return null;
    }

    const save = (publicLinks: boolean): void =>
    {
        setSaving(true);
        setError(null);
        void saveSharePolicy(publicLinks).then((sent) =>
        {
            setSaving(false);

            if (sent.ok)
            {
                setPolicy(sent.value);
            }
            else
            {
                setError(sent.error);
            }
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
