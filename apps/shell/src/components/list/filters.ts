/**
 * 목록 위 조건 띠의 순수 규칙. 기간 · 검색 · 상태를 클라이언트에서 거른다(Console 의 목록 필터를 따른다).
 *
 * ⚠ 검색은 이름의 부분 일치이거나 번호의 정확한 일치다(「이름 또는 정확한 번호」). 번호는 화면에 보이는 번호(`agent_…`)와 DB 의 번호를 모두 받는다.
 * ⚠ 시각은 넣어 받는다(`now`). 렌더 중에 `Date.now()` 를 호출하지 않으므로 첫 그리기 전(`undefined`)에는 기간으로 거르지 않는다.
 */
export type Period = "all" | "today" | "hour" | "day" | "week" | "month";

export const PERIODS: ReadonlyArray<{ readonly value: Period; readonly label: string }> = [
    { value: "all", label: "전체 기간" },
    { value: "today", label: "오늘" },
    { value: "hour", label: "최근 1시간" },
    { value: "day", label: "최근 하루" },
    { value: "week", label: "최근 7일" },
    { value: "month", label: "최근 30일" },
];

const HOUR = 3_600_000;

const SPAN: Readonly<Record<Exclude<Period, "all" | "today">, number>> = { hour: HOUR, day: 24 * HOUR, week: 7 * 24 * HOUR, month: 30 * 24 * HOUR };

/** 이 기간이 시작하는 시각(ms). 「전체 기간」은 시작이 없다. 「오늘」은 이 브라우저의 시간대 자정이다 */
export const periodStart = (period: Period, now: number): number | undefined =>
{
    if (period === "all")
    {
        return undefined;
    }

    if (period === "today")
    {
        const midnight = new Date(now);

        midnight.setHours(0, 0, 0, 0);

        return midnight.getTime();
    }

    return now - SPAN[period];
};

/** 시각이 기간 안에 드는가. 지금을 모르거나(`undefined`) 시각을 읽지 못하면 거르지 않는다 */
export const inPeriod = (iso: string, period: Period, now: number | undefined): boolean =>
{
    const start = now === undefined ? undefined : periodStart(period, now);
    const at = Date.parse(iso);

    return start === undefined || Number.isNaN(at) || at >= start;
};

/** 검색어가 이름의 일부이거나 번호와 정확히 같은가. 빈 검색어는 모두 맞는다 */
export const matchesQuery = (query: string, name: string, ids: ReadonlyArray<string>): boolean =>
{
    const needle = query.trim();

    return needle === "" || name.toLowerCase().includes(needle.toLowerCase()) || ids.includes(needle);
};

/**
 * 긴 번호의 가운데를 `…` 로 줄인다. 앞과 뒤를 남겨 서로 다른 번호가 구별되게 한다. `max` 는 `…` 를 포함한 글자 수다.
 */
export const middleEllipsis = (text: string, max = 18): string =>
{
    if (text.length <= max || max < 3)
    {
        return text;
    }

    const keep = max - 1;
    const head = Math.ceil(keep / 2);

    return `${text.slice(0, head)}…${text.slice(text.length - (keep - head))}`;
};

/** 화면에 보이는 번호. DB 의 번호(UUID)에서 하이픈을 빼고 24자만 남겨 종류 접두어를 붙인다(Console 의 `agent_…` 꼴) */
export const displayId = (kind: "agent" | "depl" | "env" | "sesn", id: string): string => `${kind}_${id.replace(/-/g, "").slice(0, 24)}`;

/** 줄 목록에서 보관한 것을 가리는 「상태」 조건. 기본은 「활성」이다 */
export type ActivityFilter = "active" | "all";

export const ACTIVITY_OPTIONS: ReadonlyArray<{ readonly value: ActivityFilter; readonly label: string }> = [
    { value: "active", label: "활성" },
    { value: "all", label: "전체" },
];
