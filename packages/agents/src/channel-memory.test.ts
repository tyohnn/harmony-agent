import { describe, expect, it } from "vitest";

import { channelKey, channelOfKey, clipTokens, DEFAULT_DAILY, digestPath, localDay, localTime, rhythmOf, roughTokens, SUMMARY_PATH, SUMMARY_TOKEN_LIMIT, summaryVerdict, threadFilePath, threadTitle } from "./channel-memory";

/**
 * 채널의 기억. 요약 · 일지 · 스레드 파일의 경로, 어림 토큰과 요약의 상한, 날짜를 세는 시간대, 하루 한 번 깨우는 설정.
 */
describe("어림 토큰과 요약의 상한", () =>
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

    it("요약은 2천 토큰까지 받고, 넘으면 어림 크기와 상한을 함께 알려 줄이게 한다", () =>
    {
        expect(summaryVerdict("가".repeat(1_333))).toEqual({ kind: "fits", tokens: SUMMARY_TOKEN_LIMIT });
        expect(summaryVerdict("가".repeat(1_334))).toEqual({ kind: "too_long", tokens: 2_001, limit: 2_000 });
        expect(summaryVerdict("")).toEqual({ kind: "fits", tokens: 0 });
    });
});

describe("채널의 글과 경로", () =>
{
    it("채널은 드라이브의 공간 번호와 같은 꼴(team:<번호> · project:<번호>)로 주고받고, 꼴이 틀리면 채널이 아니다", () =>
    {
        expect(channelKey({ kind: "team", teamId: "t1" })).toBe("team:t1");
        expect(channelOfKey("project:p1")).toEqual({ kind: "project", projectId: "p1" });
        expect(channelOfKey("org")).toBeUndefined();
        expect(channelOfKey("team:")).toBeUndefined();
        expect(channelOfKey("team:a:b")).toBeUndefined();
    });

    it("요약은 .channel/요약.md, 그날 일지는 .channel/요약/<날짜>.md, 스레드는 .channel/스레드/<날짜>-<제목>.md 다", () =>
    {
        expect(SUMMARY_PATH).toBe(".channel/요약.md");
        expect(digestPath("2026-11-05")).toBe(".channel/요약/2026-11-05.md");
        expect(threadFilePath("2026-11-05", "가을 캠페인 카피 초안")).toBe(".channel/스레드/2026-11-05-가을-캠페인-카피-초안.md");
    });

    it("스레드 파일의 이름에서는 경로를 깨는 글자와 앞의 점을 빼고, 남는 것이 없으면 「스레드」다", () =>
    {
        expect(threadFilePath("2026-11-05", "../a/b: c?")).toBe(".channel/스레드/2026-11-05-a-b-c.md");
        expect(threadFilePath("2026-11-05", "///")).toBe(".channel/스레드/2026-11-05-스레드.md");
    });

    it("스레드의 제목은 뿌리 메시지의 첫 줄에서 멘션을 빼고 40자까지다. 이름이 긴 구성원의 멘션부터 뺀다", () =>
    {
        expect(threadTitle("@리서처 2 가을 시장을 조사해 줘\n자세히는 캔버스에", ["리서처", "리서처 2"])).toBe("가을 시장을 조사해 줘");
        expect(threadTitle(`@카피 ${"가".repeat(50)}`, ["카피"])).toBe("가".repeat(40));
        expect(threadTitle("@카피", ["카피"])).toBe("스레드");
    });
});

describe("날짜와 하루 한 번 깨우는 설정", () =>
{
    it("날짜와 시각은 그 채널의 시간대로 센다. UTC 로 저녁 3시 반이면 서울은 다음 날 0시 반이다", () =>
    {
        const at = new Date("2026-11-05T15:30:00.000Z");

        expect([localDay(at, "Asia/Seoul"), localTime(at, "Asia/Seoul")]).toEqual(["2026-11-06", "00:30"]);
        expect([localDay(at, "UTC"), localTime(at, "UTC")]).toEqual(["2026-11-05", "15:30"]);
        expect(localDay(at, "Mars/Olympus")).toBe("2026-11-05");
    });

    it("설정 파일이 없으면 서울의 밤 11시 50분에 깨우고 날짜도 서울로 센다", () =>
    {
        expect(rhythmOf(undefined)).toEqual({ timezone: "Asia/Seoul", daily: DEFAULT_DAILY });
        expect(DEFAULT_DAILY).toEqual({ expression: "50 23 * * *", timezone: "Asia/Seoul" });
    });

    it("설정의 일정은 8단계 일정의 모양(cron 다섯 칸과 IANA 시간대)이고, 날짜는 따로 적지 않으면 그 일정의 시간대로 센다", () =>
    {
        expect(rhythmOf(JSON.stringify({ daily: { expression: "0 18 * * 1-5", timezone: "Europe/London" } }))).toEqual({
            timezone: "Europe/London",
            daily: { expression: "0 18 * * 1-5", timezone: "Europe/London" },
        });
        expect(rhythmOf(JSON.stringify({ timezone: "UTC" }))).toEqual({ timezone: "UTC", daily: { expression: "50 23 * * *", timezone: "UTC" } });
    });

    it("일정을 null 로 두면 깨우지 않고 날짜만 센다", () =>
    {
        expect(rhythmOf(JSON.stringify({ daily: null, timezone: "UTC" }))).toEqual({ timezone: "UTC" });
    });

    it("읽지 못하는 설정이나 틀린 cron · 시간대는 기본값으로 돌고 그 까닭을 싣는다. 사람이 파일을 잘못 고쳐도 일지가 멈추지 않는다", () =>
    {
        expect(rhythmOf("{")).toMatchObject({ timezone: "Asia/Seoul", daily: DEFAULT_DAILY, issue: expect.stringContaining("기본값") });
        expect(rhythmOf(JSON.stringify({ daily: { expression: "매일 저녁", timezone: "Asia/Seoul" } }))).toMatchObject({ daily: DEFAULT_DAILY, issue: expect.stringContaining("cron") });
        expect(rhythmOf(JSON.stringify({ daily: { expression: "0 18 * * *", timezone: "Mars/Olympus" } }))).toMatchObject({ daily: DEFAULT_DAILY });
    });
});
