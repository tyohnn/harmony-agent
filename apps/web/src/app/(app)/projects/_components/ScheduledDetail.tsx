"use client";

import { useState, type ReactNode } from "react";

import { Badge } from "@os-playground/ui/components/badge";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@os-playground/ui/components/breadcrumb";
import { Button } from "@os-playground/ui/components/button";
import { Switch } from "@os-playground/ui/components/switch";
import { Textarea } from "@os-playground/ui/components/textarea";
import { Clock, Pencil } from "@os-playground/ui/icons";
import { cn } from "@os-playground/ui/lib/utils";

import { ErrorText } from "@/components/screen/ErrorText";
import { cronText, triggerTitle } from "@/lib/scheduledTriggers";
import { subscriptionLabel, triggerKindLabel } from "@/lib/triggerLabels";
import type { TriggerPatch, TriggerRow } from "@/lib/triggersApi";

import { ScheduleEditor } from "./ScheduleEditor";
import { WebhookAddress } from "./WebhookAddress";

/**
 * 「예정됨」 탭에서 줄 하나를 연 상세(2026-12-09, 클로드 데스크톱 앱의 예약된 작업 상세). 맨 위 「예약된 작업 › 제목」, 제목, 「활성」 스위치 · 맡은 에이전트,
 * 「트리거」 칸(스케줄러는 일정과 다음 실행 · 연필로 `CRON_TZ=` 한 줄 고치기, 웹훅은 주소와 비밀, 앱 이벤트는 앱 · 이벤트와 구독 상태),
 * 「지침」 칸(실행할 때 에이전트에게 보낼 말, 길면 접고 「더 보기」, 연필로 고치기)이다.
 *
 * ⚠ 실물의 「모델」 줄과 「전체 보기 열기」는 두지 않았다. 트리거는 모델을 따로 갖지 않고(맡은 고용한 에이전트의 모델로 돈다), 따로 열 전체 화면이 없다.
 * ⚠ 고칠 수 없는 사람(프로젝트를 만든 사람이 아님)에게는 스위치가 꺼진 채 서고 연필 · 비밀 보기가 서지 않는다.
 */
const LONG = 400;

function Field({ title, tools, children }: { readonly title: string; readonly tools?: ReactNode; readonly children: ReactNode })
{
    return (
        <section aria-label={title} className="flex flex-col gap-2">
            <div className="flex h-7 items-center justify-between">
                <h4 className="text-[length:var(--ui-text-sm)] text-muted-foreground">{title}</h4>
                {tools}
            </div>
            <div className="rounded-lg border border-border bg-card p-3">{children}</div>
        </section>
    );
}

function Instructions({ trigger, editable, busy, onSave }: {
    readonly trigger: TriggerRow;
    readonly editable: boolean;
    readonly busy: boolean;
    readonly onSave: (message: string, after: () => void) => void;
})
{
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState(trigger.message);
    const [more, setMore] = useState(false);
    const long = trigger.message.length > LONG || trigger.message.split("\n").length > 8;
    const pencil = editable && !editing
        ? <Button type="button" variant="ghost" size="icon-sm" aria-label="지침 고치기" title="지침 고치기" onClick={() => { setDraft(trigger.message); setEditing(true); }}><Pencil aria-hidden /></Button>
        : null;

    return (
        <Field title="지침" tools={pencil}>
            {editing
                ? (
                    <form
                        aria-label="지침 고치기"
                        className="flex flex-col gap-3"
                        onSubmit={(event) =>
                        {
                            event.preventDefault();
                            onSave(draft, () => setEditing(false));
                        }}
                    >
                        <Textarea aria-label="보낼 메시지" rows={6} value={draft} onChange={(event) => setDraft(event.target.value)} />
                        <div className="flex justify-end gap-2">
                            <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>취소</Button>
                            <Button type="submit" size="sm" disabled={busy}>저장</Button>
                        </div>
                    </form>
                )
                : (
                    <div className="flex flex-col gap-2">
                        <p className={cn("whitespace-pre-wrap text-[length:var(--ui-text-sm)]", long && !more && "line-clamp-8")}>{trigger.message}</p>
                        {long ? <Button type="button" variant="ghost" size="sm" className="self-end" onClick={() => setMore(!more)}>{more ? "접기" : "더 보기"}</Button> : null}
                    </div>
                )}
        </Field>
    );
}

function ScheduleField({ trigger, editable, busy, next, onSave }: {
    readonly trigger: TriggerRow;
    readonly editable: boolean;
    readonly busy: boolean;
    readonly next: string | undefined;
    readonly onSave: (patch: TriggerPatch, after: () => void) => void;
})
{
    const [editing, setEditing] = useState(false);
    const cron = trigger.cron ?? "";
    const timezone = trigger.timezone ?? "Asia/Seoul";

    return (
        <Field title="트리거">
            {editing
                ? <ScheduleEditor cron={cron} timezone={timezone} busy={busy} onSave={(schedule) => onSave(schedule, () => setEditing(false))} onCancel={() => setEditing(false)} />
                : (
                    <div className="flex items-center gap-2 text-[length:var(--ui-text-sm)]">
                        <Clock className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                        <span className="min-w-0 truncate">{cronText(cron)}</span>
                        {trigger.enabled && next !== undefined ? <span className="truncate text-muted-foreground">다음 실행: {next}</span> : null}
                        {editable ? <Button type="button" variant="ghost" size="icon-sm" className="ml-auto" aria-label="일정 고치기" title="일정 고치기" onClick={() => setEditing(true)}><Pencil aria-hidden /></Button> : null}
                    </div>
                )}
        </Field>
    );
}

export function ScheduledDetail({ trigger, editable, busy, error, next, onChange, onBack }: {
    readonly trigger: TriggerRow;
    readonly editable: boolean;
    readonly busy: boolean;
    readonly error: string | null;
    /** 다음 실행의 글. 스케줄러가 아니거나 모르면 없다 */
    readonly next: string | undefined;
    readonly onChange: (patch: TriggerPatch, after?: () => void) => void;
    readonly onBack: () => void;
})
{
    const kind = triggerKindLabel(trigger.kind);
    const title = triggerTitle(trigger);
    const subscribed = subscriptionLabel(trigger);

    return (
        <section aria-label={`${trigger.agentName} ${kind}`} className="flex flex-col gap-5 px-4 py-3">
            <Breadcrumb>
                <BreadcrumbList>
                    <BreadcrumbItem>
                        <BreadcrumbLink render={<button type="button" onClick={onBack} />}>예약된 작업</BreadcrumbLink>
                    </BreadcrumbItem>
                    <BreadcrumbSeparator />
                    <BreadcrumbItem className="min-w-0">
                        <BreadcrumbPage className="truncate">{title}</BreadcrumbPage>
                    </BreadcrumbItem>
                </BreadcrumbList>
            </Breadcrumb>
            <div className="flex flex-col gap-2">
                <h3 className="text-[length:var(--ui-text-lg)] font-medium">{title}</h3>
                <div className="flex items-center gap-2 text-[length:var(--ui-text-sm)]">
                    <Switch aria-label={`${trigger.agentName} ${kind} 켜기`} checked={trigger.enabled} disabled={!editable || busy} onCheckedChange={(on) => onChange({ enabled: on })} />
                    <span>{trigger.enabled ? "활성" : "일시 중지됨"}</span>
                    <span aria-hidden className="text-muted-foreground">·</span>
                    <span className="truncate text-muted-foreground">{trigger.agentName}</span>
                </div>
            </div>
            {trigger.kind === "schedule"
                ? <ScheduleField trigger={trigger} editable={editable} busy={busy} next={next} onSave={(patch, after) => onChange(patch, after)} />
                : (
                    <Field title="트리거">
                        {trigger.kind === "webhook"
                            ? <WebhookAddress trigger={trigger} editable={editable} />
                            : (
                                <div className="flex items-center gap-2 text-[length:var(--ui-text-sm)]">
                                    <span className="truncate font-mono text-[length:var(--ui-text-xs)]">{trigger.appId} · {trigger.eventName}</span>
                                    {subscribed === undefined ? null : <Badge variant="secondary">{subscribed}</Badge>}
                                </div>
                            )}
                    </Field>
                )}
            <Instructions key={trigger.updatedAt} trigger={trigger} editable={editable} busy={busy} onSave={(message, after) => onChange({ message }, after)} />
            {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
        </section>
    );
}
