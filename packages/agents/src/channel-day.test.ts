import { describe, expect, it } from "vitest";

import { channelDay, channelSessionTitle, nextDay } from "./channel-day";
import { rhythmOf } from "./channel-memory";

/**
 * 채널의 하루(10c-4). 코디네이터의 채널 세션은 채널마다 하루에 하나이고, 그날 일지도 같은 날짜로 센다. 날짜는 채널의 시간대로 세고,
 * 하루 끝 정리(기본 서울의 밤 11시 50분)가 돈 뒤에 온 말은 다음 날로 간다.
 */
const seoul = rhythmOf(undefined);

describe("채널 세션의 날짜", () =>
{
    it("날짜는 채널의 시간대로 센다. 서버가 UTC 로 돌아도 서울의 아침이면 서울의 날짜다", () =>
    {
        expect(channelDay(new Date("2026-11-04T23:30:00.000Z"), seoul)).toBe("2026-11-05");
        expect(channelDay(new Date("2026-11-05T05:00:00.000Z"), rhythmOf(JSON.stringify({ timezone: "America/Los_Angeles" })))).toBe("2026-11-04");
    });

    it("그날의 하루 끝 정리가 이미 돌았으면 그 뒤에 온 말은 다음 날의 채널 세션으로 간다. 정리 앞의 말은 그날이다", () =>
    {
        expect(channelDay(new Date("2026-11-05T14:49:00.000Z"), seoul)).toBe("2026-11-05");
        expect(channelDay(new Date("2026-11-05T14:50:00.000Z"), seoul)).toBe("2026-11-06");
        expect(channelDay(new Date("2026-11-05T14:55:00.000Z"), seoul)).toBe("2026-11-06");
        expect(channelDay(new Date("2026-11-05T15:05:00.000Z"), seoul)).toBe("2026-11-06");
    });

    it("하루 끝 정리를 끈 채널(daily: null)은 자정에만 날이 바뀐다", () =>
    {
        const off = rhythmOf(JSON.stringify({ daily: null }));

        expect(channelDay(new Date("2026-11-05T14:55:00.000Z"), off)).toBe("2026-11-05");
        expect(channelDay(new Date("2026-11-05T15:00:00.000Z"), off)).toBe("2026-11-06");
    });

    it("다음 날은 달과 해를 넘긴다", () =>
    {
        expect(["2026-11-05", "2026-11-30", "2026-12-31", "2028-02-28"].map(nextDay)).toEqual(["2026-11-06", "2026-12-01", "2027-01-01", "2028-02-29"]);
    });

    it("채널 세션의 제목은 채널 이름과 그날의 달 · 일이다", () =>
    {
        expect(channelSessionTitle("마케팅", "2026-11-05")).toBe("마케팅 · 11월 5일");
    });
});
