import { Schema } from "effect";

/**
 * 콘솔의 애널리틱스 답(7d-2). 커널의 `ConsoleAnalytics` 를 화면에 필요한 칸만 읽는다.
 */
export const ToolUsageView = Schema.Struct({
    tool: Schema.String,
    calls: Schema.Number,
    failures: Schema.Number,
    retries: Schema.Number,
    by_model: Schema.Number,
    by_widget: Schema.Number,
});

export const AnalyticsView = Schema.Struct({
    appId: Schema.String,
    listed: Schema.Boolean,
    window: Schema.Struct({ from: Schema.String, to: Schema.String, days: Schema.Number }),
    installs: Schema.Struct({ total: Schema.Number, byVersion: Schema.Array(Schema.Struct({ versionId: Schema.String, installs: Schema.Number })) }),
    activeOrgs: Schema.Struct({ last7: Schema.Number, last30: Schema.Number }),
    calls: Schema.Struct({ total: Schema.Number, failed: Schema.Number, sessions: Schema.Number }),
    series: Schema.Array(Schema.Struct({ day: Schema.String, installs: Schema.Number, ok: Schema.Number, failed: Schema.Number })),
    tools: Schema.Array(ToolUsageView),
});

export type AnalyticsView = typeof AnalyticsView.Type;

/** 실패율. 호출이 없으면 대시(—)다 */
export const failureRate = (failed: number, total: number): string =>
    total === 0 ? "—" : `${Math.round((failed / total) * 1000) / 10}%`;

/** 날짜(`YYYY-MM-DD`)를 축의 짧은 텍스트(`11.6`)로 */
export const shortDay = (day: string): string =>
{
    const [, month, date] = day.split("-");

    return `${Number(month)}.${Number(date)}`;
};
