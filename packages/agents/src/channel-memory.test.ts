import { describe, expect, it } from "vitest";

import { channelKey, channelOfKey, clipTokens, localDay, localTime, rhythmOf, roughTokens, threadTitle } from "./channel-memory";

/**
 * 채널의 글과 시각. 어림 토큰, 채널의 글, 스레드의 제목, 시각을 적는 시간대.
 */
describe("어림 토큰", () =>
{
    it("한글은 한 글자에 1.5, 영문과 숫자는 0.3, 빈칸 · 부호 · 줄바꿈은 0.6 으로 넉넉히 세고 올림한다", () =>
    {
        expect(roughTokens("")).toBe(0);
        expect(roughTokens("abcdefgh")).toBe(3);
        expect(roughTokens("가을 캠페인")).toBe(9);
        expect(roughTokens("a b\n")).toBe(2);
    });

    it("자르면 상한을 넘지 않는 가장 긴 앞부분이 남고, 상한 안의 글은 그대로다", () =>
    {
        expect(clipTokens("가나다라마", 5)).toBe("가나다");
        expect(clipTokens("짧은 글", 100)).toBe("짧은 글");
    });
});

describe("채널의 글과 경로", () =>
{
    it("채널은 드라이브의 공간 번호와 같은 꼴(project:<번호>)로 주고받고, 꼴이 틀리거나 걷은 팀 채널(team:<번호>)이면 채널이 아니다", () =>
    {
        expect(channelKey({ kind: "project", projectId: "p1" })).toBe("project:p1");
        expect(channelOfKey("team:t1")).toBeUndefined();
        expect(channelOfKey("project:p1")).toEqual({ kind: "project", projectId: "p1" });
        expect(channelOfKey("org")).toBeUndefined();
        expect(channelOfKey("team:")).toBeUndefined();
        expect(channelOfKey("team:a:b")).toBeUndefined();
    });

    it("스레드의 제목은 뿌리 메시지의 첫 줄에서 멘션을 빼고 40자까지다. 이름이 긴 구성원의 멘션부터 뺀다", () =>
    {
        expect(threadTitle("@리서처 2 가을 시장을 조사해 줘\n자세히는 캔버스에", ["리서처", "리서처 2"])).toBe("가을 시장을 조사해 줘");
        expect(threadTitle(`@카피 ${"가".repeat(50)}`, ["카피"])).toBe("가".repeat(40));
        expect(threadTitle("@카피", ["카피"])).toBe("스레드");
    });
});

describe("날짜와 채널의 설정", () =>
{
    it("날짜와 시각은 그 채널의 시간대로 센다. UTC 로 저녁 3시 반이면 서울은 다음 날 0시 반이다", () =>
    {
        const at = new Date("2026-11-05T15:30:00.000Z");

        expect([localDay(at, "Asia/Seoul"), localTime(at, "Asia/Seoul")]).toEqual(["2026-11-06", "00:30"]);
        expect([localDay(at, "UTC"), localTime(at, "UTC")]).toEqual(["2026-11-05", "15:30"]);
        expect(localDay(at, "Mars/Olympus")).toBe("2026-11-05");
    });

    it("설정 파일이 없으면 날짜를 서울로 센다", () =>
    {
        expect(rhythmOf(undefined)).toEqual({ timezone: "Asia/Seoul" });
    });

    it("설정은 일지의 날짜를 셀 시간대 하나다. 옛 파일의 하루 끝 정리 일정(daily)은 읽지 않는다(10c-5)", () =>
    {
        expect(rhythmOf(JSON.stringify({ timezone: "UTC" }))).toEqual({ timezone: "UTC" });
        expect(rhythmOf(JSON.stringify({ timezone: "Europe/London", daily: { expression: "0 18 * * 1-5", timezone: "Europe/London" } }))).toEqual({ timezone: "Europe/London" });
        expect(rhythmOf(JSON.stringify({ daily: null }))).toEqual({ timezone: "Asia/Seoul" });
    });

    it("읽지 못하는 설정이나 틀린 시간대는 기본값으로 실행되고 그 이유를 싣는다. 사람이 파일을 잘못 고쳐도 일지가 멈추지 않는다", () =>
    {
        expect(rhythmOf("{")).toMatchObject({ timezone: "Asia/Seoul", issue: expect.stringContaining("기본값") });
        expect(rhythmOf(JSON.stringify({ timezone: "Mars/Olympus" }))).toMatchObject({ timezone: "Asia/Seoul", issue: expect.stringContaining("시간대") });
    });
});
