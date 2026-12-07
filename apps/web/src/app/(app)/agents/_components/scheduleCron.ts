/**
 * 일정 선택기의 순수 규칙. 「빈도 · 시각 · 요일」을 cron 다섯 칸으로 만들고, 거꾸로 cron 에서 선택기의 값을 읽는다(Console 의 일정 칸).
 *
 * ⚠ 선택기가 만드는 식은 여섯 꼴뿐이다: 매분 `* * * * *` · 매시간 `M * * * *` · 매일 `M H * * *` · 평일 `M H * * 1-5` · 매주 `M H * * D` · 직접.
 *    이 꼴이 아닌 식(5분마다, 하루 두 번 같은 식)은 읽어도 「직접 cron」으로 서고 식은 그대로 둔다. 식을 선택기의 값으로 억지로 바꾸지 않는다.
 * ⚠ 시각은 12시간제(1~12 + 오전 · 오후)로 선택하고 식에는 24시간으로 적는다. 12시는 정오(오후 12)이고 0시는 오전 12다.
 * ⚠ 요일은 0(일)~6(토)이다. 식의 7(일요일)은 0 으로 읽는다.
 */
export type Frequency = "minute" | "hour" | "day" | "weekdays" | "week" | "cron";

export type Meridiem = "am" | "pm";

export interface PickerState
{
    readonly frequency: Frequency;
    /** 1~12 */
    readonly hour: number;
    /** 0~59. 매시간이면 그 시각의 몇 분인지 */
    readonly minute: number;
    readonly meridiem: Meridiem;
    /** 0(일)~6(토) */
    readonly weekday: number;
    /** 「직접 cron」일 때의 식 */
    readonly cron: string;
}

export const FREQUENCIES: ReadonlyArray<{ readonly value: Frequency; readonly label: string }> = [
    { value: "minute", label: "매분" },
    { value: "hour", label: "매시간" },
    { value: "day", label: "매일" },
    { value: "weekdays", label: "평일" },
    { value: "week", label: "매주" },
    { value: "cron", label: "직접 cron" },
];

export const WEEKDAYS: ReadonlyArray<string> = ["일요일", "월요일", "화요일", "수요일", "목요일", "금요일", "토요일"];

/** 평일 오전 9시. Console 의 처음 값이다 */
export const DEFAULT_PICKER: PickerState = { frequency: "weekdays", hour: 9, minute: 0, meridiem: "am", weekday: 1, cron: "0 9 * * 1-5" };

/** 12시간제의 시각을 24시간으로 */
export const to24 = (hour: number, meridiem: Meridiem): number => (hour % 12) + (meridiem === "pm" ? 12 : 0);

/** 24시간제의 시각을 12시간제로 */
export const from24 = (hour24: number): { readonly hour: number; readonly meridiem: Meridiem } => ({ hour: hour24 % 12 === 0 ? 12 : hour24 % 12, meridiem: hour24 >= 12 ? "pm" : "am" });

/** 선택기의 값에서 cron 식. 「직접 cron」이면 적힌 식 그대로다 */
export const cronOf = (state: PickerState): string =>
{
    const time = `${state.minute} ${to24(state.hour, state.meridiem)}`;

    switch (state.frequency)
    {
        case "minute":
            return "* * * * *";
        case "hour":
            return `${state.minute} * * * *`;
        case "day":
            return `${time} * * *`;
        case "weekdays":
            return `${time} * * 1-5`;
        case "week":
            return `${time} * * ${state.weekday}`;
        case "cron":
            return state.cron;
    }
};

const MINUTE = String.raw`(\d{1,2})`;
const HOUR = String.raw`(\d{1,2})`;

const inRange = (text: string | undefined, max: number): number | undefined =>
{
    const value = text === undefined ? NaN : Number(text);

    return Number.isInteger(value) && value >= 0 && value <= max ? value : undefined;
};

/** cron 식에서 선택기의 값. 선택기의 꼴이 아니면 「직접 cron」으로 서고 식을 그대로 둔다 */
export const pickerOf = (expression: string): PickerState =>
{
    const text = expression.trim().replace(/\s+/g, " ");
    const custom: PickerState = { ...DEFAULT_PICKER, frequency: "cron", cron: expression };

    if (text === "* * * * *")
    {
        return { ...DEFAULT_PICKER, frequency: "minute", cron: text };
    }

    const hourly = new RegExp(`^${MINUTE} \\* \\* \\* \\*$`).exec(text);

    if (hourly !== null)
    {
        const minute = inRange(hourly[1], 59);

        return minute === undefined ? custom : { ...DEFAULT_PICKER, frequency: "hour", minute, cron: text };
    }

    const timed = new RegExp(`^${MINUTE} ${HOUR} \\* \\* (\\*|1-5|[0-7])$`).exec(text);

    if (timed === null)
    {
        return custom;
    }

    const minute = inRange(timed[1], 59);
    const hour24 = inRange(timed[2], 23);

    if (minute === undefined || hour24 === undefined)
    {
        return custom;
    }

    const clock = { ...DEFAULT_PICKER, minute, ...from24(hour24), cron: text };
    const days = timed[3];

    if (days === "*")
    {
        return { ...clock, frequency: "day" };
    }

    return days === "1-5" ? { ...clock, frequency: "weekdays" } : { ...clock, frequency: "week", weekday: Number(days) % 7 };
};

/** 「직접 cron」으로 바꾼다. 지금 선택기가 만든 식을 그대로 가져가 고치게 한다 */
export const editAsCron = (state: PickerState): PickerState => ({ ...state, frequency: "cron", cron: cronOf(state) });

/** 빈도를 바꾼다. 시각은 그대로 두고, 「직접 cron」에서 돌아올 때는 식을 다시 읽어 맞는 꼴이면 그 꼴로 선다 */
export const withFrequency = (state: PickerState, frequency: Frequency): PickerState =>
{
    if (frequency === "cron")
    {
        return editAsCron(state);
    }

    if (state.frequency === "cron")
    {
        const read = pickerOf(state.cron);

        return { ...(read.frequency === "cron" ? DEFAULT_PICKER : read), frequency };
    }

    return { ...state, frequency };
};

/** 시간대 이름에 「(GMT+09:00) Asia/Seoul」 꼴로 그 시각의 UTC 차이를 붙인다. 읽지 못하는 시간대면 이름만 돌려준다 */
export const timezoneLabel = (timezone: string, at: Date): string =>
{
    try
    {
        const part = new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "longOffset" }).formatToParts(at).find((item) => item.type === "timeZoneName")?.value;

        return `(${part === "GMT" || part === undefined ? "GMT+00:00" : part}) ${timezone}`;
    }
    catch
    {
        return timezone;
    }
};

const offsetMinutes = (label: string): number =>
{
    const match = /GMT([+-])(\d{2}):(\d{2})/.exec(label);

    return match === null ? 0 : (match[1] === "-" ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3]));
};

/** 선택할 수 있는 시간대. UTC 차이가 앞선 쪽이 위이고, 지금 값은 목록에 없어도 끼워 넣는다 */
export const timezoneChoices = (at: Date, current: string): ReadonlyArray<{ readonly value: string; readonly label: string }> =>
{
    const names = new Set<string>(["UTC", current]);

    try
    {
        for (const name of Intl.supportedValuesOf("timeZone"))
        {
            names.add(name);
        }
    }
    catch
    {
        names.add("Asia/Seoul");
    }

    return [...names]
        .filter((name) => name !== "")
        .map((value) => ({ value, label: timezoneLabel(value, at) }))
        .sort((left, right) => offsetMinutes(right.label) - offsetMinutes(left.label) || left.value.localeCompare(right.value));
};

const clockText = (state: PickerState): string => `${state.meridiem === "am" ? "오전" : "오후"} ${state.hour}:${String(state.minute).padStart(2, "0")}`;

/** 일정을 사용자 메시지로: 「평일 오전 9:00」 · 「매주 월요일 오후 2:30」. 선택기의 꼴이 아니면 식 그대로다 */
export const scheduleSummary = (expression: string): string =>
{
    const state = pickerOf(expression);

    switch (state.frequency)
    {
        case "minute":
            return "매분";
        case "hour":
            return `매시 ${String(state.minute).padStart(2, "0")}분`;
        case "day":
            return `매일 ${clockText(state)}`;
        case "weekdays":
            return `평일 ${clockText(state)}`;
        case "week":
            return `매주 ${WEEKDAYS[state.weekday] ?? ""} ${clockText(state)}`;
        case "cron":
            return expression;
    }
};
