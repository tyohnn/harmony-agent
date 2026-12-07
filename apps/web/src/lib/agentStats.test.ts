import { describe, expect, it } from "vitest";

import { chartData, dailySeries, errorRate, percentiles, rateText, statusGroup, sumCounts, type SessionStatRow } from "./agentStats";

const NOW = new Date(2026, 10, 8, 12).getTime();

const row = (overrides: Partial<SessionStatRow> = {}): SessionStatRow => ({
    id: "s",
    status: "finished",
    startedAt: new Date(NOW).toISOString(),
    updatedAt: new Date(NOW).toISOString(),
    costUsd: 0,
    inputTokens: 0,
    outputTokens: 0,
    activeMs: 0,
    turns: 0,
    errored: false,
    tools: {},
    stops: {},
    ...overrides,
});

describe("에이전트 수치", () =>
{
    it("오류율은 오류로 끝난 세션의 비율이고, 세션이 없으면 모른다", () =>
    {
        expect(errorRate([])).toBeUndefined();
        expect(errorRate([row(), row({ errored: true }), row(), row()])).toBe(0.25);
        expect(rateText(undefined)).toBe("-");
        expect(rateText(0.25)).toBe("25%");
        expect(rateText(0.032)).toBe("3.2%");
        expect(rateText(0)).toBe("0%");
    });

    it("상태는 실행 중 · 대기 · 끝남으로 묶는다", () =>
    {
        expect([statusGroup("starting"), statusGroup("running"), statusGroup("waiting"), statusGroup("finished"), statusGroup("failed")]).toEqual(["running", "running", "waiting", "done", "done"]);
    });

    it("하루마다 연 세션 수를 에이전트별로 쌓고 기간 밖은 세지 않는다", () =>
    {
        const old = new Date(NOW - 40 * 86_400_000).toISOString();
        const yesterday = new Date(NOW - 86_400_000).toISOString();
        const series = dailySeries([row({ agentId: "a" }), row({ agentId: "a" }), row({ agentId: "b", startedAt: yesterday }), row({ agentId: "a", startedAt: old })], (session) => session.agentId ?? "", NOW, 30);

        expect(series.days).toHaveLength(30);
        expect(series.keys).toEqual(["a", "b"]);
        expect(series.counts["a"]?.at(-1)).toBe(2);
        expect(series.counts["b"]?.at(-2)).toBe(1);
        expect(series.max).toBe(2);
    });

    it("백분위는 가장 가까운 순위로 센다", () =>
    {
        expect(percentiles([])).toBeUndefined();
        expect(percentiles([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])).toEqual({ p50: 5, p90: 9, p95: 10 });
    });

    it("이름마다의 횟수를 더해 많은 것부터 준다", () =>
    {
        expect(sumCounts([{ Read: 1, Bash: 3 }, { Read: 4 }])).toEqual([["Read", 5], ["Bash", 3]]);
    });

    it("그림의 재료는 상위 묶음 밖을 기타로 합치고 작은 묶음을 앞에 둔다", () =>
    {
        const sessions = ["a", "a", "a", "b", "b", "c", "d"].map((agentId) => row({ agentId }));
        const data = chartData(dailySeries(sessions, (session) => session.agentId ?? "", NOW, 3), (key) => key.toUpperCase(), 2);

        expect(data.series.map((item) => item.label)).toEqual(["B", "기타", "A"]);
        expect(data.rows).toHaveLength(3);
        expect(data.rows.at(-1)).toMatchObject({ day: "11/8", s0: 2, s1: 2, s2: 3 });
    });
});
