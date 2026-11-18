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
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Switch } from "@os-playground/ui/components/switch";
import { Textarea } from "@os-playground/ui/components/textarea";
import { Copy, Eye, Pencil, RefreshCw } from "@os-playground/ui/icons";

import { changeTriggerAction, triggerSecretAction } from "@/app/(app)/_lib/projectActions";
import { ErrorText } from "@/components/screen/ErrorText";
import { paths } from "@/lib/paths";
import { subscriptionLabel, triggerKindLabel } from "@/lib/triggerLabels";
import type { TriggerPatch, TriggerRow } from "@/lib/triggersApi";
import { useNowOnce } from "@/lib/useNow";

import { SchedulePicker } from "../../agents/_components/SchedulePicker";
import { cronOf, pickerOf, scheduleSummary } from "../../agents/_components/scheduleCron";

/**
 * 프로젝트 설정 › 트리거의 한 줄(2026-11-18). 어느 에이전트를 무슨 말로 실행할지, 켜기, 스케줄러면 cron 요약, 웹훅이면 주소와 서명 비밀(보기 · 다시 만들기),
 * 앱 이벤트면 앱 · 이벤트 이름과 구독 배지. 「고치기」를 누르면 말과 스케줄을 그 자리에서 고친다.
 *
 * ⚠ 앱 이벤트 줄을 켜면 서버가 앱에 구독을 신청한다. 앱이 받지 않으면 줄은 꺼진 채이고 그 이유를 줄 아래에 보인다.
 *
 * ⚠ 비밀은 「비밀 보기」를 누를 때만 읽는다. 없으면 그때 만든다. 다시 만들면 앞의 비밀로 서명한 요청을 받지 않으므로 확인 창을 띄운다.
 * ⚠ 켜기 · 고치기 · 비밀은 Server Action 이고, 줄은 액션의 답으로 제 상태를 맞춘다(다시 그리지 않는다).
 * ⚠ 주소의 origin 은 그린 뒤에 읽는다. 서버가 그린 글과 어긋나지 않게 하려는 것이다.
 */
const copy = (text: string): void =>
{
    void navigator.clipboard?.writeText(text).catch(() => undefined);
};

function WebhookAddress({ trigger, editable }: { readonly trigger: TriggerRow; readonly editable: boolean })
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

/** 말과 스케줄을 고치는 칸. 스케줄은 배포된 에이전트 만들기와 같은 선택기다 */
function TriggerEditor({ trigger, busy, onSave, onCancel }: {
    readonly trigger: TriggerRow;
    readonly busy: boolean;
    readonly onSave: (patch: TriggerPatch) => void;
    readonly onCancel: () => void;
})
{
    const now = useNowOnce();
    const [message, setMessage] = useState(trigger.message);
    const [picker, setPicker] = useState(() => pickerOf(trigger.cron ?? ""));
    const [timezone, setTimezone] = useState(trigger.timezone ?? "Asia/Seoul");

    return (
        <form
            aria-label={`${trigger.agentName} 트리거 고치기`}
            className="flex flex-col gap-3"
            onSubmit={(event) =>
            {
                event.preventDefault();
                onSave({ message, ...(trigger.kind === "schedule" ? { cron: cronOf(picker), timezone } : {}) });
            }}
        >
            <Textarea aria-label="보낼 메시지" rows={2} value={message} onChange={(event) => setMessage(event.target.value)} />
            {trigger.kind === "schedule" ? <SchedulePicker value={picker} timezone={timezone} now={now} onChange={setPicker} onTimezone={setTimezone} /> : null}
            <div className="flex justify-end gap-2">
                <Button type="button" size="sm" variant="ghost" onClick={onCancel}>취소</Button>
                <Button type="submit" size="sm" disabled={busy}>저장</Button>
            </div>
        </form>
    );
}

export function TriggerItem({ initial, editable }: { readonly initial: TriggerRow; readonly editable: boolean })
{
    const [trigger, setTrigger] = useState(initial);
    const [editing, setEditing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [busy, startTransition] = useTransition();
    const kind = triggerKindLabel(trigger.kind);
    const subscribed = subscriptionLabel(trigger);

    const change = (patch: TriggerPatch, after?: () => void): void =>
    {
        setError(null);
        startTransition(async () =>
        {
            const sent = await changeTriggerAction(trigger.projectId, trigger.id, patch);

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            setTrigger({ ...sent.value, agentName: trigger.agentName });
            after?.();
        });
    };

    return (
        <li aria-label={`${trigger.agentName} ${kind}`} className="flex flex-col gap-2 border-b border-border py-3">
            <div className="flex items-center gap-2">
                <span className="min-w-0 truncate font-medium">{trigger.agentName}</span>
                <Badge variant="outline">{kind}</Badge>
                {trigger.kind === "schedule" && trigger.cron !== undefined ? <span className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{scheduleSummary(trigger.cron)} · {trigger.timezone}</span> : null}
                {trigger.kind === "app_event" ? <span className="truncate font-mono text-[length:var(--ui-text-xs)] text-muted-foreground">{trigger.appId} · {trigger.eventName}</span> : null}
                {subscribed === undefined ? null : <Badge variant="secondary">{subscribed}</Badge>}
                <span className="ml-auto flex items-center gap-2">
                    {editable && !editing ? <Button type="button" variant="ghost" size="icon-sm" aria-label={`${trigger.agentName} ${kind} 고치기`} title="고치기" onClick={() => setEditing(true)}><Pencil aria-hidden /></Button> : null}
                    <Switch aria-label={`${trigger.agentName} ${kind} 켜기`} checked={trigger.enabled} disabled={!editable || busy} onCheckedChange={(on) => change({ enabled: on })} />
                </span>
            </div>
            {editing
                ? <TriggerEditor trigger={trigger} busy={busy} onSave={(patch) => change(patch, () => setEditing(false))} onCancel={() => setEditing(false)} />
                : <p className="whitespace-pre-wrap text-[length:var(--ui-text-sm)] text-muted-foreground">{trigger.message}</p>}
            {trigger.kind === "webhook" ? <WebhookAddress trigger={trigger} editable={editable} /> : null}
            {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
        </li>
    );
}
