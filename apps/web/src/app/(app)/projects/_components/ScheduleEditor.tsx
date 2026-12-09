"use client";

import { useState } from "react";

import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Input } from "@os-playground/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";

import { validSchedule } from "@os-playground/agents";

import { FieldError, invalidProps } from "@/components/form/FieldError";
import { cronLine, cronText, presetOf, readCronLine, SCHEDULE_PRESETS, withPreset, type SchedulePreset } from "@/lib/scheduledTriggers";

/**
 * 「예정됨」 상세의 일정 고치기(2026-12-09, 클로드 데스크톱 앱의 예약된 작업 › 트리거). 위에 고르기(매시간 · 매일 · 평일 · 매주 · 사용자 지정),
 * 그 아래 `CRON_TZ=<시간대> <식>` 한 줄과 시간대 배지, 그 밑에 일정의 글, 끝에 취소 · 저장이다.
 *
 * ⚠ 고르기를 바꾸면 지금 식의 시각을 이어 간 식으로 한 줄이 바뀌고, 한 줄을 고치면 고르기가 그 식의 꼴을 따라간다.
 * ⚠ 읽지 못하는 식 · 시간대면 일정의 글 대신 오류가 서고 저장이 꺼진다. 서버도 같은 검사를 한다.
 */
export function ScheduleEditor({ cron, timezone, busy, onSave, onCancel }: {
    readonly cron: string;
    readonly timezone: string;
    readonly busy: boolean;
    readonly onSave: (next: { readonly cron: string; readonly timezone: string }) => void;
    readonly onCancel: () => void;
})
{
    const [line, setLine] = useState(() => cronLine(cron, timezone));
    const read = readCronLine(line, timezone);
    const ok = read.cron !== "" && validSchedule({ expression: read.cron, timezone: read.timezone });
    const error = ok ? undefined : "cron 다섯 칸과 시간대(예: CRON_TZ=Asia/Seoul)를 확인해 주세요.";

    return (
        <form
            aria-label="일정 고치기"
            className="flex flex-col gap-3"
            onSubmit={(event) =>
            {
                event.preventDefault();

                if (ok)
                {
                    onSave(read);
                }
            }}
        >
            <NativeSelect aria-label="반복" className="w-fit" value={presetOf(read.cron)} onChange={(event) => setLine(cronLine(withPreset(read.cron, event.target.value as SchedulePreset), read.timezone))}>
                {SCHEDULE_PRESETS.map((preset) => <NativeSelectOption key={preset.value} value={preset.value}>{preset.label}</NativeSelectOption>)}
            </NativeSelect>
            <div className="flex items-center gap-2">
                <Input aria-label="cron 식" className="font-mono" value={line} onChange={(event) => setLine(event.target.value)} {...invalidProps("schedule-line-error", error)} />
                <Badge variant="outline" className="shrink-0">{read.timezone}</Badge>
            </div>
            {ok ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{cronText(read.cron)}</p> : <FieldError id="schedule-line-error">{error}</FieldError>}
            <div className="flex justify-end gap-2">
                <Button type="button" size="sm" variant="ghost" onClick={onCancel}>취소</Button>
                <Button type="submit" size="sm" disabled={busy || !ok}>저장</Button>
            </div>
        </form>
    );
}
