import { describe, expect, it } from "vitest";

import { channelDigest } from "./channelDigest";

/**
 * 채널이 바뀌었다는 신호의 지문. 화면이 그린 창구의 답과 지금의 답을 견준다.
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
