import { describe, expect, it } from "vitest";

import { latestRunIn, parseCron, upcomingRuns, validTimezone } from "./cron";

/**
 * 일정(cron). Managed Agents 의 예약 배포처럼 다섯 칸 POSIX cron 을 IANA 시간대의 벽시계로 맞춘다.
 *
 * ⚠ 기대값은 그날의 시차로 손으로 셈했다. 서울은 항상 UTC+9, 뉴욕은 2026-03-08 에 EDT(UTC-4)로 가고 2026-11-01 에 EST(UTC-5)로 돌아온다.
 */
const iso = (dates: ReadonlyArray<Date>): ReadonlyArray<string> => dates.map((date) => date.toISOString());

const runs = (expression: string, timezone: string, after: string, count: number): ReadonlyArray<string> =>
    iso(upcomingRuns({ expression, timezone }, new Date(after), count));

describe("일정(cron)", () =>
{
    it("다섯 칸의 별 · 수 · 범위 · 목록 · 간격 · 이름을 읽고, 일곱 번째 요일(7)은 일요일로 본다", () =>
    {
        const cron = parseCron("*/15 9-17/4 1,15 JAN-mar mon,7");

        expect(cron === undefined ? undefined : [...cron.minutes]).toEqual([0, 15, 30, 45]);
        expect(cron === undefined ? undefined : [...cron.hours]).toEqual([9, 13, 17]);
        expect(cron === undefined ? undefined : [...cron.days]).toEqual([1, 15]);
        expect(cron === undefined ? undefined : [...cron.months]).toEqual([1, 2, 3]);
        expect(cron === undefined ? undefined : [...cron.weekdays].sort()).toEqual([0, 1]);
        expect(parseCron("5/20 * * * *")?.minutes).toEqual(new Set([5, 25, 45]));
    });

    it("칸 수가 다르거나 범위를 벗어나거나 거꾸로 된 범위 · 0 간격 · 모르는 글자는 읽지 않는다", () =>
    {
        for (const wrong of ["", "* * * *", "* * * * * *", "60 * * * *", "* 24 * * *", "* * 0 * *", "* * * 13 *", "* * * * 8", "5-1 * * * *", "*/0 * * * *", "a * * * *", "1,,2 * * * *"])
        {
            expect(parseCron(wrong), wrong).toBeUndefined();
        }
    });

    it("IANA 시간대는 이름이 있을 때만 받는다", () =>
    {
        expect(validTimezone("Asia/Seoul")).toBe(true);
        expect(validTimezone("UTC")).toBe(true);
        expect(validTimezone("Mars/Olympus")).toBe(false);
        expect(validTimezone("")).toBe(false);
    });

    it("다음 실행은 그 시간대의 벽시계로 맞추고, 주어진 시각보다 엄격히 뒤다", () =>
    {
        // 2026-11-05 목요일 09:30 KST 에서 본 평일 오전 9시
        expect(runs("0 9 * * 1-5", "Asia/Seoul", "2026-11-05T00:30:00.000Z", 3)).toEqual(["2026-11-06T00:00:00.000Z", "2026-11-09T00:00:00.000Z", "2026-11-10T00:00:00.000Z"]);
        expect(runs("0 9 * * 1-5", "Asia/Seoul", "2026-11-06T00:00:00.000Z", 1)).toEqual(["2026-11-09T00:00:00.000Z"]);
        expect(runs("*/30 * * * *", "UTC", "2026-11-05T00:29:59.999Z", 2)).toEqual(["2026-11-05T00:30:00.000Z", "2026-11-05T01:00:00.000Z"]);
    });

    it("날짜와 요일을 둘 다 좁히면 둘 중 하나만 맞아도 실행된다(POSIX)", () =>
    {
        // 2026-11 의 금요일은 6 · 13 · 20 · 27 일이고 15 일은 일요일이다
        expect(runs("0 0 15 * 5", "UTC", "2026-11-05T00:00:00.000Z", 4)).toEqual(["2026-11-06T00:00:00.000Z", "2026-11-13T00:00:00.000Z", "2026-11-15T00:00:00.000Z", "2026-11-20T00:00:00.000Z"]);
        expect(runs("0 0 */10 * *", "UTC", "2026-11-05T00:00:00.000Z", 2)).toEqual(["2026-11-11T00:00:00.000Z", "2026-11-21T00:00:00.000Z"]);
    });

    it("서머타임이 바뀌어도 벽시계의 같은 시각에 실행된다", () =>
    {
        expect(runs("0 20 * * *", "America/New_York", "2026-10-31T12:00:00.000Z", 2)).toEqual(["2026-11-01T00:00:00.000Z", "2026-11-02T01:00:00.000Z"]);
    });

    it("봄에 없는 벽시계 시각은 건너뛰고, 가을에 두 번 오는 시각은 두 번 실행된다", () =>
    {
        expect(runs("30 2 * * *", "America/New_York", "2026-03-07T00:00:00.000Z", 2)).toEqual(["2026-03-07T07:30:00.000Z", "2026-03-09T06:30:00.000Z"]);
        expect(runs("30 1 * * *", "America/New_York", "2026-10-31T12:00:00.000Z", 3)).toEqual(["2026-11-01T05:30:00.000Z", "2026-11-01T06:30:00.000Z", "2026-11-02T06:30:00.000Z"]);
    });

    it("오지 않는 날짜(2월 30일)나 읽지 못하는 일정은 다음 실행이 없다", () =>
    {
        expect(runs("0 0 30 2 *", "UTC", "2026-11-05T00:00:00.000Z", 1)).toEqual([]);
        expect(runs("0 0 29 2 *", "UTC", "2026-11-05T00:00:00.000Z", 1)).toEqual(["2028-02-29T00:00:00.000Z"]);
        expect(runs("0 9 * *", "Asia/Seoul", "2026-11-05T00:00:00.000Z", 1)).toEqual([]);
        expect(runs("0 9 * * *", "Mars/Olympus", "2026-11-05T00:00:00.000Z", 1)).toEqual([]);
    });

    it("창 안의 실행 시각은 마지막 하나만 선택하고, 창의 앞 끝은 넣지 않으며 뒤 끝은 넣는다", () =>
    {
        const every = { expression: "* * * * *", timezone: "UTC" };

        expect(latestRunIn(every, new Date("2026-11-05T08:58:40.000Z"), new Date("2026-11-05T09:00:10.000Z"))?.toISOString()).toBe("2026-11-05T09:00:00.000Z");
        expect(latestRunIn(every, new Date("2026-11-05T09:00:00.000Z"), new Date("2026-11-05T09:00:59.000Z"))).toBeUndefined();
        expect(latestRunIn({ expression: "0 9 * * *", timezone: "Asia/Seoul" }, new Date("2026-11-04T23:59:00.000Z"), new Date("2026-11-05T00:00:00.000Z"))?.toISOString()).toBe("2026-11-05T00:00:00.000Z");
    });
});
