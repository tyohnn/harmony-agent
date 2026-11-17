import { describe, expect, it } from "vitest";

import { channelDigest, checkDelay, nextSignal } from "./channelDigest";

/**
 * 채널이 바뀌었다는 신호의 지문. 화면이 그린 창구의 답과 지금의 답을 비교한다.
 */
const feed = { status: 200, text: "{\"posts\":[]}" };
const files = { status: 200, text: "[]" };

describe("채널 화면의 지문", () =>
{
    it("같은 답이면 지문이 같다", () =>
    {
        expect(channelDigest([feed, files])).toBe(channelDigest([{ ...feed }, { ...files }]));
    });

    it("본문이나 파일의 답이 하나라도 바뀌면 지문이 바뀐다", () =>
    {
        expect(channelDigest([{ ...feed, text: "{\"posts\":[{\"id\":\"1\"}]}" }, files])).not.toBe(channelDigest([feed, files]));
        expect(channelDigest([feed, { ...files, text: "[{\"path\":\"a.md\"}]" }])).not.toBe(channelDigest([feed, files]));
    });

    it("상태 번호가 바뀌면(볼 수 없게 됨) 몸이 같아도 지문이 바뀐다", () =>
    {
        expect(channelDigest([{ ...feed, status: 404 }, files])).not.toBe(channelDigest([feed, files]));
    });

    it("두 답의 경계가 옮겨 가도 같은 지문이 되지 않는다", () =>
    {
        expect(channelDigest([{ status: 200, text: "ab" }, { status: 200, text: "c" }])).not.toBe(channelDigest([{ status: 200, text: "a" }, { status: 200, text: "bc" }]));
    });
});

describe("채널이 바뀌었다는 신호", () =>
{
    it("화면이 그린 지문과 지금 지문이 같으면 알리지 않는다", () =>
    {
        expect(nextSignal("a", "a")).toBeUndefined();
    });

    it("다르면 지금 지문을 알리고, 다음에는 그 지문과 비교한다", () =>
    {
        const sent = nextSignal("a", "b");

        expect(sent).toBe("b");
        expect(nextSignal(sent ?? "", "b")).toBeUndefined();
    });

    it("볼 수 없게 되어 창구가 404 로 답하면 지문이 바뀌어 알린다", () =>
    {
        const before = channelDigest([feed, files]);
        const gone = channelDigest([{ status: 404, text: "{\"error\":\"채널이 없어요.\"}" }, files]);

        expect(nextSignal(before, gone)).toBe(gone);
    });
});

describe("알림이 몰릴 때 지문을 다시 짓는 때", () =>
{
    it("마지막으로 지은 지 간격이 지났으면 바로 짓는다", () =>
    {
        expect(checkDelay(1_000, 3_000, 1_000)).toBe(0);
    });

    it("간격 안에 온 알림은 남은 시간만큼 기다렸다 한 번 짓는다", () =>
    {
        expect(checkDelay(1_000, 1_400, 1_000)).toBe(600);
    });
});
