import { Schema } from "effect";

import { paths } from "./paths";
import { read } from "./request";

/**
 * 에이전트 개요 · 세션 목록 · 관찰 가능성이 함께 읽는 세션 수치(커널의 `sessionStats`)와 그 셈.
 *
 * ⚠ 셈은 모두 순수 함수다. 지금 시각은 넣어 받는다(`now`). 렌더 중에 시계를 읽지 않는다.
 * ⚠ 오류율은 오류로 끝난(실패 · 오류 결과) 세션의 비율이다. 세션이 없으면 `undefined` 라 「-」로 적는다.
 */
export const SessionStatRow = Schema.Struct({
    id: Schema.String,
    instanceId: Schema.optionalKey(Schema.String),
    agentId: Schema.optionalKey(Schema.String),
    agentVersion: Schema.optionalKey(Schema.Number),
    status: Schema.String,
    startedAt: Schema.String,
    updatedAt: Schema.String,
    costUsd: Schema.Number,
    inputTokens: Schema.Number,
    outputTokens: Schema.Number,
    activeMs: Schema.Number,
    turns: Schema.Number,
    errored: Schema.Boolean,
    tools: Schema.Record(Schema.String, Schema.Number),
    stops: Schema.Record(Schema.String, Schema.Number),
});

export type SessionStatRow = typeof SessionStatRow.Type;

/** 최근 `days` 일 안에 활동한 세션의 수치. 읽지 못하면 빈 목록이다 */
export const listSessionStats = async (days = 30): Promise<ReadonlyArray<SessionStatRow>> => (await read(Schema.Array(SessionStatRow), paths.agentStatsApi(days))) ?? [];

/** 오류율(0~1). 세션이 없으면 `undefined` */
export const errorRate = (sessions: ReadonlyArray<SessionStatRow>): number | undefined =>
    sessions.length === 0 ? undefined : sessions.filter((session) => session.errored).length / sessions.length;

/** 「3.2%」. 모르면 「-」 */
export const rateText = (rate: number | undefined): string => (rate === undefined ? "-" : `${(rate * 100).toFixed(rate === 0 || rate >= 0.1 ? 0 : 1)}%`);

/** 상태 조건: Console 의 실행 중 · 대기 · 끝남에 우리 상태를 맞춘다 */
export type StatusGroup = "running" | "waiting" | "done";

export const STATUS_GROUPS: ReadonlyArray<{ readonly value: StatusGroup | "all"; readonly label: string }> = [
    { value: "all", label: "전체" },
    { value: "running", label: "실행 중" },
    { value: "waiting", label: "대기" },
    { value: "done", label: "끝남" },
];

/** 도는 중(시작 · 실행)은 실행 중, 승인을 기다리면 대기, 끝났거나 멈췄으면 끝남 */
export const statusGroup = (status: string): StatusGroup => (status === "starting" || status === "running" ? "running" : status === "waiting" ? "waiting" : "done");

const pad = (value: number): string => String(value).padStart(2, "0");

/** 이 브라우저의 시간대로 본 날짜 열쇠(`2026-11-08`) */
export const dayKey = (at: number): string =>
{
    const date = new Date(at);

    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

const DAY_MS = 86_400_000;

export interface DailySeries
{
    /** 오래된 날부터 `days` 개의 날짜 열쇠 */
    readonly days: ReadonlyArray<string>;
    /** 묶음 열쇠(에이전트)들. 많이 쓴 것부터 */
    readonly keys: ReadonlyArray<string>;
    /** `counts[key][i]` 가 `days[i]` 날 그 묶음의 세션 수 */
    readonly counts: Readonly<Record<string, ReadonlyArray<number>>>;
    readonly max: number;
}

const total = (values: ReadonlyArray<number>): number => values.reduce((sum, value) => sum + value, 0);

/** 하루마다 연 세션 수를 묶음(에이전트)별로 쌓는다. 기간 밖의 세션은 센 적 없는 것이다 */
export const dailySeries = (sessions: ReadonlyArray<SessionStatRow>, groupOf: (session: SessionStatRow) => string, now: number, days = 30): DailySeries =>
{
    const keysOfDays = Array.from({ length: days }, (_, index) => dayKey(now - (days - 1 - index) * DAY_MS));
    const position = new Map(keysOfDays.map((key, index) => [key, index]));
    const counts: Record<string, Array<number>> = {};

    for (const session of sessions)
    {
        const at = position.get(dayKey(Date.parse(session.startedAt)));

        if (at !== undefined)
        {
            const group = groupOf(session);
            const row = counts[group] ?? Array.from({ length: days }, () => 0);

            row[at] = (row[at] ?? 0) + 1;
            counts[group] = row;
        }
    }

    const keys = Object.keys(counts).sort((left, right) => total(counts[right] ?? []) - total(counts[left] ?? []));
    const max = keysOfDays.reduce((best, _, index) => Math.max(best, keys.reduce((sum, key) => sum + (counts[key]?.[index] ?? 0), 0)), 0);

    return { days: keysOfDays, keys, counts, max };
};

export interface Percentiles
{
    readonly p50: number;
    readonly p90: number;
    readonly p95: number;
}

/** 가장 가까운 순위로 센 백분위. 값이 없으면 `undefined` */
export const percentiles = (values: ReadonlyArray<number>): Percentiles | undefined =>
{
    if (values.length === 0)
    {
        return undefined;
    }

    const sorted = [...values].sort((left, right) => left - right);
    const at = (p: number): number => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))] ?? 0;

    return { p50: at(50), p90: at(90), p95: at(95) };
};

/** 이름마다의 횟수 표들을 하나로 더해 많은 것부터 준다 */
export const sumCounts = (tables: ReadonlyArray<Readonly<Record<string, number>>>): ReadonlyArray<readonly [string, number]> =>
{
    const sum: Record<string, number> = {};

    for (const table of tables)
    {
        for (const [name, count] of Object.entries(table))
        {
            sum[name] = (sum[name] ?? 0) + count;
        }
    }

    return Object.entries(sum).sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]));
};

/** 「$0.078」 */
export const dollars = (value: number): string => `$${value.toFixed(value >= 10 ? 2 : 3)}`;

export interface ChartData
{
    readonly rows: ReadonlyArray<Record<string, string | number>>;
    readonly series: ReadonlyArray<{ readonly key: string; readonly label: string }>;
}

const OTHERS = "기타";

/**
 * 하루 세션 수 그림의 재료. 가장 많이 쓴 `top` 개 묶음은 따로 두고 나머지는 「기타」 하나로 합친다. 작은 묶음이 앞에 서야 그림에서 가려지지 않는다.
 * 줄의 날짜 칸(`day`)은 「11/8」 꼴이다.
 */
export const chartData = (series: DailySeries, labelOf: (key: string) => string, top = 4): ChartData =>
{
    const kept = series.keys.slice(0, top);
    const rest = series.keys.slice(top);
    const groups = [...kept.map((key) => ({ label: labelOf(key), values: series.counts[key] ?? [] })), ...(rest.length === 0 ? [] : [{ label: OTHERS, values: series.days.map((_, index) => rest.reduce((sum, key) => sum + (series.counts[key]?.[index] ?? 0), 0)) }])];
    const ordered = [...groups].sort((left, right) => total(left.values) - total(right.values));
    const named = ordered.map((group, index) => ({ key: `s${index}`, label: group.label, values: group.values }));

    return {
        series: named.map(({ key, label }) => ({ key, label })),
        rows: series.days.map((day, index) => ({
            day: `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`,
            ...Object.fromEntries(named.map((group) => [group.key, group.values[index] ?? 0])),
        })),
    };
};
