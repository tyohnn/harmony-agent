"use client";

import { useState, useTransition } from "react";

import { Switch } from "@os-playground/ui/components/switch";

import { changeTriggerAction } from "@/app/(app)/_lib/projectActions";
import { PendingLines } from "@/components/screen/Pending";
import { nextRunText, triggerLine, triggerTitle } from "@/lib/scheduledTriggers";
import { triggerKindLabel } from "@/lib/triggerLabels";
import type { TriggerPatch, TriggerRow } from "@/lib/triggersApi";
import { useNowOnce } from "@/lib/useNow";

import { nextRunAt } from "../../agents/_components/labels";
import type { ProjectScheduledValues } from "../_lib/loadProjectTab";

import { ScheduledDetail } from "./ScheduledDetail";

/**
 * 프로젝트 화면 오른쪽 「예정됨」 탭(2026-12-09). 클로드 데스크톱 앱 Code 탭의 「예정됨」을 따라 프로젝트의 트리거(스케줄러 · 웹훅 · 앱 이벤트)를
 * 줄로 세운다: 제목(보낼 말의 첫 줄) · 「일정 · 다음 실행」 한 줄 · 켜기 스위치. 줄을 누르면 같은 칸이 그 트리거의 상세(`ScheduledDetail`)가 되고
 * 「예약된 작업」을 누르면 목록으로 돌아온다. 트리거로 실행한 세션은 「세션」 탭에 선다.
 *
 * ⚠ 탭은 주소(`?tab=scheduled`)에 있고 트리거는 서버가 탭을 열 때 읽어 넘긴다(`values`). 읽는 동안 목록 자리만 기다리는 얼굴이다.
 * ⚠ 연 상세는 주소에 두지 않는다. 다시 읽을 것이 없는 칸 안의 이동이다(`.claude/rules/data-fetching.md`).
 * ⚠ 켜기 · 고치기는 Server Action 이고, 줄은 액션의 답으로 제 상태를 맞춘다(다시 그리지 않는다). 앱 이벤트 줄을 켜면 서버가 앱에 구독을 신청하고,
 *   앱이 받지 않으면 줄은 꺼진 채 그 이유가 선다.
 * ⚠ 다음 실행은 그린 뒤의 지금으로 셈한다(`useNowOnce`). 그리기 전에는 일정만 선다.
 */
const nextOf = (trigger: TriggerRow, now: number): string | undefined =>
{
    if (trigger.kind !== "schedule" || trigger.cron === undefined)
    {
        return undefined;
    }

    const timezone = trigger.timezone ?? "Asia/Seoul";
    const at = nextRunAt({ expression: trigger.cron, timezone }, now);

    return at === undefined ? undefined : nextRunText(at, now, timezone);
};

function TriggerList({ triggers, editable, busy, errors, now, onOpen, onChange }: {
    readonly triggers: ReadonlyArray<TriggerRow>;
    readonly editable: boolean;
    readonly busy: boolean;
    readonly errors: Readonly<Record<string, string>>;
    readonly now: number;
    readonly onOpen: (id: string) => void;
    readonly onChange: (trigger: TriggerRow, patch: TriggerPatch) => void;
})
{
    if (triggers.length === 0)
    {
        return <p className="px-4 py-3 text-[length:var(--ui-text-sm)] text-muted-foreground">아직 예약된 작업이 없어요. 트리거가 있는 에이전트를 더하면 여기에 생겨요.</p>;
    }

    return (
        <ul aria-label="예약된 작업" className="flex flex-col py-1">
            {triggers.map((trigger) =>
            {
                const kind = triggerKindLabel(trigger.kind);
                const error = errors[trigger.id];

                return (
                    <li key={trigger.id} aria-label={`${trigger.agentName} ${kind}`} className="flex flex-col">
                        <div className="flex items-center gap-3 px-2">
                            <button type="button" className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-md px-2 py-2.5 text-left hover:bg-muted/60" onClick={() => onOpen(trigger.id)}>
                                <span className="truncate text-[length:var(--ui-text-sm)] font-medium">{triggerTitle(trigger)}</span>
                                <span className="truncate text-[length:var(--ui-text-xs)] text-muted-foreground">{triggerLine(trigger, nextOf(trigger, now))}</span>
                            </button>
                            <Switch aria-label={`${trigger.agentName} ${kind} 켜기`} checked={trigger.enabled} disabled={!editable || busy} onCheckedChange={(on) => onChange(trigger, { enabled: on })} />
                        </div>
                        {error === undefined ? null : <p role="alert" className="px-4 pb-2 text-[length:var(--ui-text-xs)] text-destructive">{error}</p>}
                    </li>
                );
            })}
        </ul>
    );
}

function Scheduled({ initial, editable, opened, onOpen }: {
    readonly initial: ReadonlyArray<TriggerRow>;
    readonly editable: boolean;
    readonly opened: string | undefined;
    readonly onOpen: (id: string | undefined) => void;
})
{
    const now = useNowOnce();
    const [triggers, setTriggers] = useState(initial);
    const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
    const [busy, startTransition] = useTransition();
    const shown = triggers.find((trigger) => trigger.id === opened);

    const change = (trigger: TriggerRow, patch: TriggerPatch, after?: () => void): void =>
    {
        setErrors(({ [trigger.id]: _, ...rest }) => rest);
        startTransition(async () =>
        {
            const sent = await changeTriggerAction(trigger.projectId, trigger.id, patch);

            if (!sent.ok)
            {
                setErrors((before) => ({ ...before, [trigger.id]: sent.error }));

                return;
            }

            setTriggers((before) => before.map((each) => (each.id === trigger.id ? { ...sent.value, agentName: each.agentName } : each)));
            after?.();
        });
    };

    return shown === undefined
        ? <TriggerList triggers={triggers} editable={editable} busy={busy} errors={errors} now={now} onOpen={onOpen} onChange={change} />
        : (
            <ScheduledDetail
                trigger={shown}
                editable={editable}
                busy={busy}
                error={errors[shown.id] ?? null}
                next={nextOf(shown, now)}
                onChange={(patch, after) => change(shown, patch, after)}
                onBack={() => onOpen(undefined)}
            />
        );
}

export function ProjectScheduledPanel({ values }: { readonly values: ProjectScheduledValues | undefined })
{
    // ⚠ 연 상세는 줄의 상태 밖에 둔다. 고친 뒤 서버가 다시 읽어 줄을 새로 세워도 상세가 닫히지 않게
    const [opened, setOpened] = useState<string | undefined>(undefined);

    if (values === undefined)
    {
        return <div className="px-4 py-3"><PendingLines lines={3} /></div>;
    }

    if (values.triggers === undefined)
    {
        return <p className="px-4 py-3 text-[length:var(--ui-text-sm)] text-muted-foreground">예약된 작업을 읽지 못했어요. 다시 열어 주세요.</p>;
    }

    // ⚠ 서버가 새로 읽은 목록이 오면 줄의 상태를 그 값으로 다시 세운다
    return <Scheduled key={values.triggers.triggers.map((trigger) => `${trigger.id}:${trigger.updatedAt}`).join(",")} initial={values.triggers.triggers} editable={values.triggers.editable} opened={opened} onOpen={setOpened} />;
}
