import { toolUsage, type ToolCallFact, type ToolUsage } from "./records";

/**
 * 콘솔의 애널리틱스(7d-2). 스토어의 앱 하나를 설치한 조직들의 사용량을 모은다. 조직의 이름과 번호는 받지 않는다.
 *
 * ⚠ **집계만 낸다.** 조직마다의 줄이나 대화의 텍스트는 담지 않는다. 대화는 공유에 동의한 조직만 따로 본다(7d-3).
 * ⚠ 날은 UTC 의 날짜(`YYYY-MM-DD`)로 센다. 창은 `days` 날을 오늘까지 거슬러 하루도 빠짐없이 내고, 쓰임이 없는 날은 0 이다.
 * ⚠ 활성 조직은 그 기간에 그 앱의 도구를 한 번이라도 호출한 조직이다(모델이든 화면이든).
 */
export interface OrgUsage
{
    /** 처음 설치한 때(ISO) */
    readonly installedAt: string;
    /** 지금 실행되고 있는 버전 */
    readonly versionId: string;
    readonly calls: ReadonlyArray<ToolCallFact>;
}

export interface DayUsage
{
    readonly day: string;
    /** 그날 처음 설치한 조직 수 */
    readonly installs: number;
    readonly ok: number;
    readonly failed: number;
}

export interface AppAnalytics
{
    readonly window: { readonly from: string; readonly to: string; readonly days: number };
    readonly installs: { readonly total: number; readonly byVersion: ReadonlyArray<{ readonly versionId: string; readonly installs: number }> };
    readonly activeOrgs: { readonly last7: number; readonly last30: number };
    /** 창 안의 도구 호출 */
    readonly calls: { readonly total: number; readonly failed: number; readonly sessions: number };
    readonly series: ReadonlyArray<DayUsage>;
    /** 창 안의 도구마다의 사용량 */
    readonly tools: ReadonlyArray<ToolUsage>;
}

const DAY = 24 * 60 * 60 * 1000;

/** UTC 의 날짜 */
export const dayOf = (at: number): string => new Date(at).toISOString().slice(0, 10);

export const appAnalytics = (orgs: ReadonlyArray<OrgUsage>, now: Date, days = 30): AppAnalytics =>
{
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const from = today - (days - 1) * DAY;
    const end = today + DAY;
    const inWindow = (at: number): boolean => at >= from && at < end;
    const activeSince = (since: number): number => orgs.filter((org) => org.calls.some((call) => call.at >= since && call.at < end)).length;
    const calls = orgs.flatMap((org) => org.calls).filter((call) => inWindow(call.at));
    const series = Array.from({ length: days }, (_, index) => dayOf(from + index * DAY));
    const byDay = new Map(series.map((day) => [day, { installs: 0, ok: 0, failed: 0 }]));

    for (const org of orgs)
    {
        const row = byDay.get(dayOf(Date.parse(org.installedAt)));

        if (row !== undefined)
        {
            row.installs += 1;
        }
    }

    for (const call of calls)
    {
        const row = byDay.get(dayOf(call.at));

        if (row !== undefined)
        {
            row.ok += call.ok ? 1 : 0;
            row.failed += call.ok ? 0 : 1;
        }
    }

    const versions = new Map<string, number>();

    for (const org of orgs)
    {
        versions.set(org.versionId, (versions.get(org.versionId) ?? 0) + 1);
    }

    return {
        window: { from: dayOf(from), to: dayOf(today), days },
        installs: { total: orgs.length, byVersion: [...versions].map(([versionId, installs]) => ({ versionId, installs })).sort((left, right) => right.installs - left.installs) },
        activeOrgs: { last7: activeSince(today - 6 * DAY), last30: activeSince(today - 29 * DAY) },
        calls: { total: calls.length, failed: calls.filter((call) => !call.ok).length, sessions: new Set(calls.map((call) => call.sessionId)).size },
        series: series.map((day) => ({ day, ...(byDay.get(day) ?? { installs: 0, ok: 0, failed: 0 }) })),
        tools: toolUsage(calls),
    };
};
