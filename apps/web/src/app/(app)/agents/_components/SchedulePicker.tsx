"use client";

import { useMemo, type ReactNode } from "react";

import { Button } from "@os-playground/ui/components/button";
import { Input } from "@os-playground/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";
import { Clock } from "@os-playground/ui/icons";

import { validSchedule } from "@os-playground/agents";

import { FieldError, invalidProps } from "@/components/form/FieldError";
import { InfoTip } from "@/components/form/InfoTip";

import { nextRunsAt, wallTime } from "./labels";
import { cronOf, editAsCron, FREQUENCIES, timezoneChoices, WEEKDAYS, withFrequency, type Frequency, type Meridiem, type PickerState } from "./scheduleCron";

/**
 * 일정 선택기. Console 의 일정 칸을 따른다: 빈도(매분 · 매시간 · 매일 · 평일 · 매주 · 직접 cron) · 시간대 · 시각(오전 | 오후) · 매주면 요일,
 * 만들어진 cron 식과 「cron 고치기」, 「다음 5회」.
 *
 * ⚠ 「cron 고치기」는 빈도를 「직접 cron」으로 바꾸고 지금 식을 가져가 고치게 한다. 직접 적은 식이 선택기의 꼴이면 빈도로 돌아올 때 시각을 이어 간다.
 * ⚠ 다음 5회는 그린 뒤에 셈한다(`now`). 읽지 못하는 식 · 시간대면 목록 대신 오류를 보인다.
 * ⚠ 실행 시각은 목표다. 늦게 시작할 수 있다는 것을 ⓘ 로 알린다.
 */
function Labeled({ label, children, htmlFor }: { readonly label: string; readonly children: ReactNode; readonly htmlFor?: string })
{
    return (
        <div className="flex flex-col gap-1.5">
            <label className="font-medium" {...(htmlFor === undefined ? {} : { htmlFor })}>{label}</label>
            {children}
        </div>
    );
}

const range = (from: number, to: number): ReadonlyArray<number> => Array.from({ length: to - from + 1 }, (_, index) => from + index);

const two = (value: number): string => String(value).padStart(2, "0");

export function SchedulePicker({ value, timezone, now, onChange, onTimezone }: {
    readonly value: PickerState;
    readonly timezone: string;
    /** 이 브라우저의 지금(ms). 0 이면 아직 그리기 전이다 */
    readonly now: number;
    readonly onChange: (next: PickerState) => void;
    readonly onTimezone: (next: string) => void;
})
{
    const cron = cronOf(value);
    const schedule = { expression: cron.trim(), timezone: timezone.trim() };
    const ok = validSchedule(schedule);
    const upcoming = ok ? nextRunsAt(schedule, now, 5) : [];
    const zones = useMemo(() => timezoneChoices(new Date(now), timezone), [now, timezone]);
    const clocked = value.frequency === "day" || value.frequency === "weekdays" || value.frequency === "week";
    const error = ok ? undefined : "cron 다섯 칸과 시간대(예: Asia/Seoul)를 확인해 주세요.";

    return (
        <div className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-2">
                <Labeled label="빈도" htmlFor="schedule-frequency">
                    <NativeSelect id="schedule-frequency" aria-label="빈도" value={value.frequency} onChange={(event) => onChange(withFrequency(value, event.target.value as Frequency))}>
                        {FREQUENCIES.map((choice) => <NativeSelectOption key={choice.value} value={choice.value}>{choice.label}</NativeSelectOption>)}
                    </NativeSelect>
                </Labeled>
                <Labeled label="시간대" htmlFor="schedule-timezone">
                    <NativeSelect id="schedule-timezone" aria-label="시간대" value={timezone} onChange={(event) => onTimezone(event.target.value)}>
                        {zones.map((zone) => <NativeSelectOption key={zone.value} value={zone.value}>{zone.label}</NativeSelectOption>)}
                    </NativeSelect>
                </Labeled>
            </div>

            {value.frequency === "week"
                ? (
                    <Labeled label="요일" htmlFor="schedule-weekday">
                        <NativeSelect id="schedule-weekday" aria-label="요일" value={String(value.weekday)} onChange={(event) => onChange({ ...value, weekday: Number(event.target.value) })}>
                            {WEEKDAYS.map((name, index) => <NativeSelectOption key={name} value={String(index)}>{name}</NativeSelectOption>)}
                        </NativeSelect>
                    </Labeled>
                )
                : null}

            {clocked || value.frequency === "hour"
                ? (
                    <Labeled label="시각">
                        <div className="flex flex-wrap items-center gap-2">
                            {clocked
                                ? (
                                    <>
                                        <NativeSelect aria-label="시" value={String(value.hour)} onChange={(event) => onChange({ ...value, hour: Number(event.target.value) })}>
                                            {range(1, 12).map((hour) => <NativeSelectOption key={hour} value={String(hour)}>{`${hour}시`}</NativeSelectOption>)}
                                        </NativeSelect>
                                        <NativeSelect aria-label="분" value={String(value.minute)} onChange={(event) => onChange({ ...value, minute: Number(event.target.value) })}>
                                            {range(0, 59).map((minute) => <NativeSelectOption key={minute} value={String(minute)}>{`${two(minute)}분`}</NativeSelectOption>)}
                                        </NativeSelect>
                                        <div role="radiogroup" aria-label="오전 오후" className="flex rounded-md bg-muted p-0.5">
                                            {([["am", "오전"], ["pm", "오후"]] as const satisfies ReadonlyArray<readonly [Meridiem, string]>).map(([key, label]) => (
                                                <Button key={key} type="button" size="sm" role="radio" aria-checked={value.meridiem === key} variant={value.meridiem === key ? "secondary" : "ghost"} onClick={() => onChange({ ...value, meridiem: key })}>{label}</Button>
                                            ))}
                                        </div>
                                    </>
                                )
                                : (
                                    <NativeSelect aria-label="분" value={String(value.minute)} onChange={(event) => onChange({ ...value, minute: Number(event.target.value) })}>
                                        {range(0, 59).map((minute) => <NativeSelectOption key={minute} value={String(minute)}>{`매시 ${two(minute)}분`}</NativeSelectOption>)}
                                    </NativeSelect>
                                )}
                        </div>
                    </Labeled>
                )
                : null}

            {value.frequency === "cron"
                ? (
                    <Labeled label="cron 식" htmlFor="schedule-cron">
                        <Input id="schedule-cron" aria-label="cron 식" className="font-mono" value={value.cron} onChange={(event) => onChange({ ...value, cron: event.target.value })} {...invalidProps("schedule-error", error)} />
                        <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">분 시 일 월 요일 순이에요. <code className="font-mono">*</code> 모두 · <code className="font-mono">*&#47;5</code> 5마다 · <code className="font-mono">1-5</code> 범위</p>
                    </Labeled>
                )
                : (
                    <div className="flex items-center gap-2 text-[length:var(--ui-text-sm)]">
                        <span className="text-muted-foreground">cron</span>
                        <code aria-label="만들어진 cron 식" className="rounded bg-muted px-1.5 py-0.5 font-mono">{cron}</code>
                        <Button type="button" variant="ghost" size="sm" onClick={() => onChange(editAsCron(value))}>cron 고치기</Button>
                    </div>
                )}

            {ok
                ? (
                    <div className="flex flex-col gap-1.5">
                        <span className="flex items-center gap-1 font-medium">다음 5회<InfoTip label="실행 시각 안내">표시한 시각은 목표예요. 분 단위 일정은 몇 초, 시간 단위 이상은 최대 9분쯤 늦게 시작할 수 있어요.</InfoTip></span>
                        <ul aria-label="다음 5회" className="flex flex-col gap-1 text-[length:var(--ui-text-sm)] text-muted-foreground">
                            {upcoming.map((at) => <li key={at} className="flex items-center gap-2"><Clock className="size-3.5" aria-hidden />{wallTime(at, schedule.timezone)}</li>)}
                        </ul>
                    </div>
                )
                : <FieldError id="schedule-error">{error}</FieldError>}
        </div>
    );
}
