import { describe, expect, it } from "vitest";

import { cronOf, DEFAULT_PICKER, editAsCron, from24, pickerOf, scheduleSummary, timezoneChoices, timezoneLabel, to24, withFrequency } from "./scheduleCron";

/**
 * 일정 선택기: 빈도 · 시각 · 요일 ↔ cron 식.
 */
describe("선택기의 값에서 cron 식", () =>
{
    it("처음 값은 평일 오전 9시다", () =>
    {
        expect(cronOf(DEFAULT_PICKER)).toBe("0 9 * * 1-5");
    });

    it("빈도마다 식의 꼴이 다르다", () =>
    {
        const at = { ...DEFAULT_PICKER, minute: 30, hour: 2, meridiem: "pm" as const, weekday: 3 };

        expect(cronOf({ ...at, frequency: "minute" })).toBe("* * * * *");
        expect(cronOf({ ...at, frequency: "hour" })).toBe("30 * * * *");
        expect(cronOf({ ...at, frequency: "day" })).toBe("30 14 * * *");
        expect(cronOf({ ...at, frequency: "weekdays" })).toBe("30 14 * * 1-5");
        expect(cronOf({ ...at, frequency: "week" })).toBe("30 14 * * 3");
        expect(cronOf({ ...at, frequency: "cron", cron: "*/5 * * * *" })).toBe("*/5 * * * *");
    });

    it("12시간제의 12 는 정오(오후)와 자정(오전)이다", () =>
    {
        expect(to24(12, "am")).toBe(0);
        expect(to24(12, "pm")).toBe(12);
        expect(to24(1, "pm")).toBe(13);
        expect(from24(0)).toEqual({ hour: 12, meridiem: "am" });
        expect(from24(12)).toEqual({ hour: 12, meridiem: "pm" });
        expect(from24(23)).toEqual({ hour: 11, meridiem: "pm" });
    });
});

describe("cron 식에서 선택기의 값", () =>
{
    it("선택기가 만든 식은 모두 그 꼴로 돌아온다", () =>
    {
        for (const expression of ["* * * * *", "15 * * * *", "0 9 * * *", "0 0 * * 1-5", "45 23 * * 0", "5 12 * * 6"])
        {
            const read = pickerOf(expression);

            expect(read.frequency).not.toBe("cron");
            expect(cronOf(read)).toBe(expression);
        }
    });

    it("요일 7 은 일요일(0)이다", () =>
    {
        expect(pickerOf("0 9 * * 7")).toMatchObject({ frequency: "week", weekday: 0 });
    });

    it("선택기의 꼴이 아닌 식은 직접 cron 이고 식을 그대로 둔다", () =>
    {
        for (const expression of ["*/5 * * * *", "0 9,18 * * *", "0 9 1 * *", "0 9 * * 1,3", "61 * * * *", "0 24 * * *", "not a cron"])
        {
            expect(pickerOf(expression)).toMatchObject({ frequency: "cron", cron: expression });
        }
    });
});

describe("빈도 바꾸기", () =>
{
    it("「cron 고치기」는 지금 식을 가지고 직접 cron 으로 간다", () =>
    {
        expect(editAsCron(DEFAULT_PICKER)).toMatchObject({ frequency: "cron", cron: "0 9 * * 1-5" });
    });

    it("직접 cron 에서 돌아올 때 식이 선택기의 꼴이면 그 시각을 이어 가고, 아니면 처음 값에서 시작한다", () =>
    {
        const back = withFrequency({ ...DEFAULT_PICKER, frequency: "cron", cron: "30 14 * * 3" }, "day");

        expect(cronOf(back)).toBe("30 14 * * *");
        expect(cronOf(withFrequency({ ...DEFAULT_PICKER, frequency: "cron", cron: "*/5 * * * *" }, "day"))).toBe("0 9 * * *");
    });

    it("선택하개끼리 바꾸면 시각을 그대로 둔다", () =>
    {
        expect(cronOf(withFrequency({ ...DEFAULT_PICKER, hour: 7, minute: 15 }, "day"))).toBe("15 7 * * *");
    });
});

describe("시간대", () =>
{
    const winter = new Date("2026-01-15T00:00:00Z");

    it("이름 앞에 그 시각의 UTC 차이를 붙인다", () =>
    {
        expect(timezoneLabel("Asia/Seoul", winter)).toBe("(GMT+09:00) Asia/Seoul");
        expect(timezoneLabel("UTC", winter)).toBe("(GMT+00:00) UTC");
        expect(timezoneLabel("America/New_York", winter)).toBe("(GMT-05:00) America/New_York");
    });

    it("읽지 못하는 시간대는 이름만 돌려준다", () =>
    {
        expect(timezoneLabel("Mars/Base", winter)).toBe("Mars/Base");
    });

    it("지금 값이 목록에 없어도 끼워 넣고, 한 번만 세운다", () =>
    {
        const choices = timezoneChoices(winter, "Asia/Seoul");

        expect(choices.filter((choice) => choice.value === "Asia/Seoul")).toHaveLength(1);
        expect(choices.some((choice) => choice.value === "UTC")).toBe(true);
        expect(timezoneChoices(winter, "Mars/Base").some((choice) => choice.value === "Mars/Base")).toBe(true);
    });
});

describe("일정을 사용자 메시지로", () =>
{
    it("선택기의 꼴이면 빈도와 시각을 말하고, 아니면 식 그대로다", () =>
    {
        expect(scheduleSummary("* * * * *")).toBe("매분");
        expect(scheduleSummary("5 * * * *")).toBe("매시 05분");
        expect(scheduleSummary("0 9 * * 1-5")).toBe("평일 오전 9:00");
        expect(scheduleSummary("30 14 * * 1")).toBe("매주 월요일 오후 2:30");
        expect(scheduleSummary("0 0 * * *")).toBe("매일 오전 12:00");
        expect(scheduleSummary("*/5 * * * *")).toBe("*/5 * * * *");
    });
});
