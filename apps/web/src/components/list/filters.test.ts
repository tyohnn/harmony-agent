import { describe, expect, it } from "vitest";

import { displayId, inPeriod, matchesQuery, middleEllipsis, periodStart } from "./filters";

const NOW = new Date(2026, 10, 8, 15, 30).getTime();

describe("목록 조건", () =>
{
    it("기간은 전체 · 오늘 · 최근 1시간 · 하루 · 7일 · 30일의 시작 시각을 낸다", () =>
    {
        expect(periodStart("all", NOW)).toBeUndefined();
        expect(periodStart("today", NOW)).toBe(new Date(2026, 10, 8, 0, 0).getTime());
        expect(NOW - (periodStart("hour", NOW) ?? 0)).toBe(3_600_000);
        expect(NOW - (periodStart("day", NOW) ?? 0)).toBe(24 * 3_600_000);
        expect(NOW - (periodStart("week", NOW) ?? 0)).toBe(7 * 24 * 3_600_000);
        expect(NOW - (periodStart("month", NOW) ?? 0)).toBe(30 * 24 * 3_600_000);
    });

    it("기간 안의 시각만 남기고, 지금을 모르거나 시각을 읽지 못하면 거르지 않는다", () =>
    {
        const recent = new Date(NOW - 30 * 60_000).toISOString();
        const old = new Date(NOW - 3 * 3_600_000).toISOString();

        expect(inPeriod(recent, "hour", NOW)).toBe(true);
        expect(inPeriod(old, "hour", NOW)).toBe(false);
        expect(inPeriod(old, "day", NOW)).toBe(true);
        expect(inPeriod(old, "all", NOW)).toBe(true);
        expect(inPeriod(old, "hour", undefined)).toBe(true);
        expect(inPeriod("읽을 수 없는 시각", "hour", NOW)).toBe(true);
    });

    it("검색은 이름의 부분 일치(대소문자 무시)이거나 번호의 정확한 일치다", () =>
    {
        expect(matchesQuery("", "리뷰어", ["agent_abc"])).toBe(true);
        expect(matchesQuery("뷰", "리뷰어", [])).toBe(true);
        expect(matchesQuery("REV", "Reviewer", [])).toBe(true);
        expect(matchesQuery("agent_abc", "리뷰어", ["agent_abc", "uuid-1"])).toBe(true);
        expect(matchesQuery("agent_ab", "리뷰어", ["agent_abc"])).toBe(false);
        expect(matchesQuery("  뷰  ", "리뷰어", [])).toBe(true);
    });

    it("긴 번호는 가운데를 줄여 앞뒤를 남기고, 짧은 번호는 그대로 둔다", () =>
    {
        const id = "agent_0123456789abcdef01234567";

        expect(middleEllipsis(id, 18)).toBe("agent_012…01234567");
        expect(middleEllipsis(id, 18)).toHaveLength(18);
        expect(middleEllipsis("env_abc", 18)).toBe("env_abc");
        expect(middleEllipsis("가나다라마바사아자차", 5)).toBe("가나…자차");
    });

    it("보이는 번호는 종류 접두어에 하이픈 없는 24자다", () =>
    {
        expect(displayId("agent", "01234567-89ab-cdef-0123-456789abcdef")).toBe("agent_0123456789abcdef01234567");
    });
});
