import { describe, expect, it } from "vitest";

import { keyAction, placeholderFor, slashMatches } from "./composer";
import { ago, elapsed, tokens } from "./format";

const key = (over: Partial<Parameters<typeof keyAction>[0]>): Parameters<typeof keyAction>[0] => ({ key: "Enter", shiftKey: false, metaKey: false, ctrlKey: false, isComposing: false, ...over });

describe("입력칸", () =>
{
    it("쉴 때 · 도는 동안 · 도는 동안 첨부를 붙였을 때의 안내는 실물 앱의 문구다", () =>
    {
        expect(placeholderFor(false, false)).toBe("Claude에게 질문하거나 작업을 시작하세요...");
        expect(placeholderFor(true, false)).toBe("↵ 키로 보내기, ⌘↵ 키로 대기열에 추가하여 나중에 보내기");
        expect(placeholderFor(true, true)).toBe("⌘↵ 키를 눌러 대기열에 추가하세요");
    });

    it("쉴 때 ↵ 는 보내고, 도는 동안 ↵ 와 ⌘↵ 는 대기열에 넣으며, ⇧↵ 는 줄을 바꾼다", () =>
    {
        expect(keyAction(key({}), false)).toBe("send");
        expect(keyAction(key({}), true)).toBe("queue");
        expect(keyAction(key({ metaKey: true }), true)).toBe("queue");
        expect(keyAction(key({ shiftKey: true }), false)).toBe("newline");
    });

    it("한글을 조합하는 중의 ↵ 는 아무것도 하지 않는다", () =>
    {
        expect(keyAction(key({ isComposing: true }), false)).toBe("none");
    });

    it("「/」 로 시작하면 슬래시 명령을 찾고, 앞이 맞는 것을 먼저 둔다", () =>
    {
        expect(slashMatches("/re", ["code-review", "review", "release"])).toEqual(["review", "release", "code-review"]);
        expect(slashMatches("안녕 /re", ["review"])).toBeUndefined();
    });
});

describe("수의 모양", () =>
{
    it("걸린 시간과 토큰을 실물 앱의 모양으로 적는다", () =>
    {
        expect(elapsed(85_000)).toBe("1분 25초");
        expect(elapsed(12_400)).toBe("12초");
        expect(tokens(648_812)).toBe("648.8k");
        expect(tokens(1_000_000)).toBe("1M");
        expect(tokens(950)).toBe("950");
    });

    it("지난 시각은 분 · 시간 · 일로, 일주일이 넘으면 날짜로 적는다", () =>
    {
        const now = Date.parse("2026-11-04T12:00:00Z");

        expect(ago("2026-11-04T11:13:00Z", now)).toBe("47분");
        expect(ago("2026-11-04T05:00:00Z", now)).toBe("7시간");
        expect(ago("2026-10-29T12:00:00Z", now)).toBe("6일");
        expect(ago("2026-10-26T12:00:00Z", now)).toBe("10월 26일");
    });
});
