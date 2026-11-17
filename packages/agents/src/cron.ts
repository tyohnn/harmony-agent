/**
 * 일정(cron). Managed Agents 의 예약 배포를 따른다: 다섯 칸 POSIX cron(`분 시 날 달 요일`)을 IANA 시간대의 벽시계로 맞추고,
 * 가장 잘게는 분 단위다.
 *
 * ⚠ **벽시계로 맞춘다.** 서머타임이 바뀌어도 `0 20 * * *` 은 그 시간대의 저녁 8시에 실행된다. 봄에 없는 시각(2시 30분 등)은 실행되지 않고,
 *    가을에 두 번 오는 시각은 두 번 실행된다. 분마다 UTC 로 걸으며 그 순간의 벽시계를 읽으므로 이 규칙이 저절로 선다.
 * ⚠ **날짜와 요일을 둘 다 좁히면 둘 중 하나만 맞아도 실행된다**(vixie cron). 한쪽이 `*` 로 시작하면 둘 다 맞아야 한다.
 * ⚠ 무거운 의존 없이 `Intl.DateTimeFormat` 으로 벽시계를 읽는다. 도메인 패키지는 `effect` 밖의 런타임 의존을 두지 않는다.
 * ⚠ 순회하는 횟수에 끝을 둔다. 오지 않는 날짜(2월 30일)는 다음 실행이 없는 것으로 답한다.
 */
export interface Schedule
{
    readonly expression: string;
    readonly timezone: string;
}

export interface Cron
{
    readonly minutes: ReadonlySet<number>;
    readonly hours: ReadonlySet<number>;
    readonly days: ReadonlySet<number>;
    readonly months: ReadonlySet<number>;
    readonly weekdays: ReadonlySet<number>;
    /** 날짜 칸이 `*` 로 시작하지 않는다. 요일 칸과 함께 좁히면 둘 중 하나만 맞아도 된다 */
    readonly daysRestricted: boolean;
    readonly weekdaysRestricted: boolean;
}

interface Field
{
    readonly min: number;
    readonly max: number;
    readonly names?: ReadonlyArray<string>;
}

const MONTH_NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAY_NAMES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

const FIELDS: ReadonlyArray<Field> = [
    { min: 0, max: 59 },
    { min: 0, max: 23 },
    { min: 1, max: 31 },
    { min: 1, max: 12, names: MONTH_NAMES },
    // 요일의 7 은 일요일이다. 읽은 뒤 0 으로 접는다
    { min: 0, max: 7, names: WEEKDAY_NAMES },
];

const valueOf = (token: string, field: Field): number | undefined =>
{
    const named = field.names?.indexOf(token.toLowerCase()) ?? -1;

    if (named !== -1)
    {
        // 달의 이름은 1 부터, 요일의 이름은 0 부터다
        return named + (field.names === MONTH_NAMES ? 1 : 0);
    }

    if (!/^\d+$/.test(token))
    {
        return undefined;
    }

    const value = Number(token);

    return value >= field.min && value <= field.max ? value : undefined;
};

/** 칸 하나의 항목(`*` · `a` · `a-b` · 그 뒤의 `/n`)을 값들로 편다 */
const expand = (item: string, field: Field): ReadonlyArray<number> | undefined =>
{
    const [range = "", stepText, extra] = item.split("/");
    const step = stepText === undefined ? 1 : /^\d+$/.test(stepText) ? Number(stepText) : 0;

    if (extra !== undefined || step < 1)
    {
        return undefined;
    }

    const [startText = "", endText, rest] = range.split("-");

    if (rest !== undefined)
    {
        return undefined;
    }

    const start = range === "*" ? field.min : valueOf(startText, field);
    // `a/n` 은 a 부터 끝까지 n 씩이다
    const end = range === "*" || (endText === undefined && stepText !== undefined) ? field.max : endText === undefined ? start : valueOf(endText, field);

    if (start === undefined || end === undefined || start > end)
    {
        return undefined;
    }

    return Array.from({ length: Math.floor((end - start) / step) + 1 }, (_, index) => start + index * step);
};

const parseField = (text: string, field: Field): ReadonlySet<number> | undefined =>
{
    const values: Array<number> = [];

    for (const item of text.split(","))
    {
        const expanded = item === "" ? undefined : expand(item, field);

        if (expanded === undefined)
        {
            return undefined;
        }

        values.push(...expanded);
    }

    return new Set(values.sort((left, right) => left - right));
};

export const parseCron = (expression: string): Cron | undefined =>
{
    const parts = expression.trim().split(/\s+/);

    if (parts.length !== FIELDS.length)
    {
        return undefined;
    }

    const sets = parts.map((part, index) => parseField(part, FIELDS[index] ?? { min: 0, max: 0 }));
    const [minutes, hours, days, months, weekdays] = sets;

    if (minutes === undefined || hours === undefined || days === undefined || months === undefined || weekdays === undefined)
    {
        return undefined;
    }

    return {
        minutes,
        hours,
        days,
        months,
        weekdays: new Set([...weekdays].map((day) => day % 7)),
        daysRestricted: !(parts[2] ?? "").startsWith("*"),
        weekdaysRestricted: !(parts[4] ?? "").startsWith("*"),
    };
};

interface WallClock
{
    readonly month: number;
    readonly day: number;
    readonly weekday: number;
    readonly hour: number;
    readonly minute: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

const formatterOf = (timezone: string): Intl.DateTimeFormat | undefined =>
{
    const cached = formatters.get(timezone);

    if (cached !== undefined)
    {
        return cached;
    }

    try
    {
        const made = new Intl.DateTimeFormat("en-US", { timeZone: timezone, hourCycle: "h23", month: "numeric", day: "numeric", weekday: "short", hour: "numeric", minute: "numeric" });

        formatters.set(timezone, made);

        return made;
    }
    catch
    {
        return undefined;
    }
};

export const validTimezone = (timezone: string): boolean => timezone.trim() !== "" && formatterOf(timezone) !== undefined;

const wallClock = (formatter: Intl.DateTimeFormat, at: number): WallClock =>
{
    const parts = Object.fromEntries(formatter.formatToParts(at).map((part) => [part.type, part.value]));

    return {
        month: Number(parts["month"]),
        day: Number(parts["day"]),
        weekday: WEEKDAY_NAMES.indexOf((parts["weekday"] ?? "").toLowerCase()),
        hour: Number(parts["hour"]) % 24,
        minute: Number(parts["minute"]),
    };
};

const dayMatches = (cron: Cron, clock: WallClock): boolean =>
{
    if (!cron.months.has(clock.month))
    {
        return false;
    }

    const day = cron.days.has(clock.day);
    const weekday = cron.weekdays.has(clock.weekday);

    return cron.daysRestricted && cron.weekdaysRestricted ? day || weekday : day && weekday;
};

const MINUTE = 60_000;

/** 순회하는 횟수의 끝. 맞지 않는 날은 세 걸음에 지나므로 다섯 해 남짓이고, 2월 29일 같은 일정도 그 안에 다음 실행을 찾는다 */
const MAX_STEPS = 6_000;

/**
 * 맞지 않는 칸만큼 건너뛸 분. 날이 맞지 않으면 그날 22시 근처로, 시가 맞지 않으면 다음 시 정각으로, 분이 맞지 않으면 다음 맞는 분으로 간다.
 *
 * ⚠ 날을 건너뛸 때 자정이 아니라 22시로 가는 것은 서머타임이 바뀌는 날 하루가 23시간이어서 다음 날 0시를 건너뛰지 않게 하려는 것이다.
 */
const skip = (cron: Cron, clock: WallClock): number =>
{
    if (!dayMatches(cron, clock))
    {
        return clock.hour < 22 ? (22 - clock.hour) * 60 - clock.minute : 60 - clock.minute;
    }

    if (!cron.hours.has(clock.hour))
    {
        return 60 - clock.minute;
    }

    if (!cron.minutes.has(clock.minute))
    {
        const next = [...cron.minutes].find((minute) => minute > clock.minute);

        return (next ?? 60) - clock.minute;
    }

    return 0;
};

/** `after` 보다 엄격히 뒤이고 `until` 을 넘지 않는 실행 시각을 차례로 낸다 */
function* occurrences(schedule: Schedule, after: Date, until = Number.POSITIVE_INFINITY): Generator<Date>
{
    const cron = parseCron(schedule.expression);
    const formatter = formatterOf(schedule.timezone);

    if (cron === undefined || formatter === undefined)
    {
        return;
    }

    let at = Math.floor(after.getTime() / MINUTE) * MINUTE + MINUTE;

    for (let steps = 0; steps < MAX_STEPS && at <= until; steps += 1)
    {
        const minutes = skip(cron, wallClock(formatter, at));

        if (minutes === 0)
        {
            yield new Date(at);
            at += MINUTE;
        }
        else
        {
            at += minutes * MINUTE;
        }
    }
}

/** 다음 실행 시각 `count` 개. Managed Agents 의 `schedule.upcoming_runs_at` 이다 */
export const upcomingRuns = (schedule: Schedule, after: Date, count: number): ReadonlyArray<Date> =>
{
    const found: Array<Date> = [];

    if (count < 1)
    {
        return found;
    }

    for (const at of occurrences(schedule, after))
    {
        found.push(at);

        if (found.length >= count)
        {
            break;
        }
    }

    return found;
};

/** `(from, to]` 안의 마지막 실행 시각. 지난 실행을 몰아서 실행하지 않으므로 창 안에 여럿이어도 하나만 선택한다 */
export const latestRunIn = (schedule: Schedule, from: Date, to: Date): Date | undefined =>
{
    let latest: Date | undefined;

    for (const at of occurrences(schedule, from, to.getTime()))
    {
        latest = at;
    }

    return latest;
};
