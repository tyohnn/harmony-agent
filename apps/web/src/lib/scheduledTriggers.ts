import { cronOf, pickerOf, scheduleSummary, withFrequency, WEEKDAYS, type Frequency } from "@/app/(app)/agents/_components/scheduleCron";

import { subscriptionLabel, triggerKindLabel, type TriggerKind } from "./triggerLabels";

/**
 * 프로젝트 「예정됨」 탭의 글(2026-12-09, 클로드 데스크톱 앱 Code 탭의 「예정됨」을 따른다). 줄은 제목 · 「일정 · 다음 실행」 한 줄 · 켜기이고,
 * 누르면 「예약된 작업 › 제목」 상세에서 트리거(일정)와 지침(보낼 말)을 따로 고친다. 일정은 `CRON_TZ=<시간대> <식>` 한 줄로 고친다.
 *
 * ⚠ 트리거에는 이름 칸이 없어 제목은 보낼 말의 첫 줄이다. 말이 비었으면 「{에이전트} {종류}」다.
 * ⚠ 시각 글은 화면이 그린 뒤의 지금(`now`)으로만 셈한다. 읽지 못하는 식 · 시간대면 다음 실행을 싣지 않는다.
 */
export interface ScheduledTrigger
{
    readonly kind: TriggerKind;
    readonly agentName: string;
    readonly message: string;
    readonly enabled: boolean;
    readonly cron?: string;
    readonly timezone?: string;
    readonly appId?: string;
    readonly eventName?: string;
    readonly subscription?: "pending" | "active";
}

/** 줄과 상세의 제목. 보낼 말의 첫 줄이고, 비었으면 「{에이전트} {종류}」다 */
export const triggerTitle = (trigger: Pick<ScheduledTrigger, "kind" | "agentName" | "message">): string =>
    trigger.message.split("\n").map((line) => line.trim()).find((line) => line !== "") ?? `${trigger.agentName} ${triggerKindLabel(trigger.kind)}`;

const clock = (hour24: number, minute: number): string =>
    `${hour24 < 12 ? "오전" : "오후"} ${hour24 % 12 === 0 ? 12 : hour24 % 12}:${String(minute).padStart(2, "0")}`;

const LIST = /^\d{1,2}(,\d{1,2})+$/;

const daysText = (field: string): string | undefined =>
{
    if (field === "*")
    {
        return "매일";
    }

    if (field === "1-5")
    {
        return "평일";
    }

    const days = field.split(",").map(Number);

    return days.every((day) => Number.isInteger(day) && day >= 0 && day <= 7) ? `매주 ${days.map((day) => WEEKDAYS[day % 7]).join(", ")}` : undefined;
};

/**
 * 일정의 글: 「매일 오후 11:00」 · 「평일 오전 8:52」 · 「매시간」, 하루 여러 번이면 「오전 9:17, 오후 3:17, 매일」.
 * 선택기의 꼴도, 시 목록의 꼴도 아니면 식 그대로다.
 */
export const cronText = (expression: string): string =>
{
    const fields = expression.trim().split(/\s+/);

    if (fields.length === 5 && /^\d{1,2}$/.test(fields[0] ?? "") && LIST.test(fields[1] ?? "") && fields[2] === "*" && fields[3] === "*")
    {
        const minute = Number(fields[0]);
        const hours = (fields[1] ?? "").split(",").map(Number);
        const days = daysText(fields[4] ?? "");

        if (minute <= 59 && hours.every((hour) => hour <= 23) && days !== undefined)
        {
            return `${hours.map((hour) => clock(hour, minute)).join(", ")}, ${days}`;
        }
    }

    const picked = pickerOf(expression);

    return picked.frequency === "hour" ? "매시간" : scheduleSummary(expression);
};

const DAY = 86_400_000;

const dateParts = (at: Date, timezone: string): { readonly year: number; readonly month: number; readonly day: number } =>
{
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: timezone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(at);
    const part = (type: string): number => Number(parts.find((item) => item.type === type)?.value);

    return { year: part("year"), month: part("month"), day: part("day") };
};

/** 다음 실행의 글: 「오늘, 오후 6:04」 · 「내일, 오전 9:17」 · 「12월 14일 (월), 오전 8:43」. 날은 그 일정의 시간대로 센다 */
export const nextRunText = (iso: string, now: number, timezone: string): string =>
{
    const at = new Date(iso);
    const day = dateParts(at, timezone);
    const today = dateParts(new Date(now), timezone);
    const apart = Math.round((Date.UTC(day.year, day.month - 1, day.day) - Date.UTC(today.year, today.month - 1, today.day)) / DAY);
    const time = new Intl.DateTimeFormat("ko-KR", { timeZone: timezone, hour: "numeric", minute: "2-digit" }).format(at);

    if (apart === 0 || apart === 1)
    {
        return `${apart === 0 ? "오늘" : "내일"}, ${time}`;
    }

    const weekday = new Intl.DateTimeFormat("ko-KR", { timeZone: timezone, weekday: "short" }).format(at);

    return `${day.month}월 ${day.day}일 (${weekday}), ${time}`;
};

/**
 * 줄의 둘째 줄. 스케줄러는 「일정 · 다음 실행: …」(꺼 두었으면 「일정 · 일시 중지됨」), 웹훅은 「웹훅 · {에이전트}」,
 * 앱 이벤트는 「앱 이벤트 · {앱} · {이벤트}」와 구독 배지의 글이다. 다음 실행을 모르면(그리기 전 · 읽지 못하는 식) 일정만 선다.
 */
export const triggerLine = (trigger: ScheduledTrigger, next: string | undefined): string =>
{
    const paused = trigger.enabled ? [] : ["일시 중지됨"];

    switch (trigger.kind)
    {
        case "schedule":
            return [cronText(trigger.cron ?? ""), ...(trigger.enabled ? (next === undefined ? [] : [`다음 실행: ${next}`]) : paused)].join(" · ");
        case "webhook":
            return ["웹훅", trigger.agentName, ...paused].join(" · ");
        case "app_event":
        {
            const subscribed = subscriptionLabel(trigger);

            return ["앱 이벤트", trigger.appId ?? "", trigger.eventName ?? "", ...(subscribed === undefined ? paused : [subscribed])].filter((part) => part !== "").join(" · ");
        }
    }
};

/** 일정 한 줄. 시간대는 식 앞의 `CRON_TZ=` 로 싣는다 */
export const cronLine = (cron: string, timezone: string): string => `CRON_TZ=${timezone} ${cron}`;

/** 일정 한 줄을 식과 시간대로 나눈다. `CRON_TZ=` 가 없으면 시간대는 지금 값 그대로다 */
export const readCronLine = (text: string, timezone: string): { readonly cron: string; readonly timezone: string } =>
{
    const match = /^\s*CRON_TZ=(\S+)\s+(.*)$/.exec(text);

    return match === null ? { cron: text.trim(), timezone } : { cron: (match[2] ?? "").trim(), timezone: match[1] ?? timezone };
};

/** 일정 고치기의 고르기. 「사용자 지정」 밖은 지금 식의 시각을 이어 간다 */
export type SchedulePreset = Extract<Frequency, "hour" | "day" | "weekdays" | "week"> | "custom";

export const SCHEDULE_PRESETS: ReadonlyArray<{ readonly value: SchedulePreset; readonly label: string }> = [
    { value: "hour", label: "매시간" },
    { value: "day", label: "매일" },
    { value: "weekdays", label: "평일" },
    { value: "week", label: "매주" },
    { value: "custom", label: "사용자 지정" },
];

/** 식이 어느 고르기인지. 선택기의 꼴이 아니거나 매분이면 「사용자 지정」이다 */
export const presetOf = (cron: string): SchedulePreset =>
{
    const frequency = pickerOf(cron).frequency;

    return frequency === "hour" || frequency === "day" || frequency === "weekdays" || frequency === "week" ? frequency : "custom";
};

/** 고르기를 바꾼 식. 「사용자 지정」은 식을 그대로 둔다 */
export const withPreset = (cron: string, preset: SchedulePreset): string =>
    preset === "custom" ? cron : cronOf(withFrequency(pickerOf(cron), preset));
