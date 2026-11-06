import { describe, expect, it } from "vitest";

import { elapsed, statusWord, tokens, usageLine, withEul, withRo } from "./format";

describe("화면의 수", () =>
{
    it("걸린 시간은 1분이 안 되면 초만, 넘으면 분과 초로 적는다", () =>
    {
        expect(elapsed(12_400)).toBe("12초");
        expect(elapsed(85_000)).toBe("1분 25초");
    });

    it("토큰은 천 단위에서 k, 백만 단위에서 M 을 붙이고 끝의 .0 을 뗀다", () =>
    {
        expect(tokens(950)).toBe("950");
        expect(tokens(648_800)).toBe("648.8k");
        expect(tokens(2_000_000)).toBe("2M");
    });

    it("마지막 차례의 결과는 턴 · 초 · 달러를 한 줄로 적는다", () =>
    {
        expect(usageLine({ turns: 5, durationMs: 16_840, costUsd: 0.07812 })).toBe("5턴 · 16.8초 · $0.078");
    });

    it("세션 상태는 우리말 한두 마디로 적고, 모르는 상태는 비운다", () =>
    {
        expect(["starting", "running", "waiting", "finished", "failed", "모름"].map(statusWord)).toEqual(["도는 중", "도는 중", "승인 대기", "끝남", "멈춤", ""]);
    });
});

describe("조사", () =>
{
    it("받침이 없거나 ㄹ 받침인 이름 뒤에는 「로」, 다른 받침 뒤에는 「으로」를 붙인다", () =>
    {
        expect(withRo("나")).toBe("나로");
        expect(withRo("이웃")).toBe("이웃으로");
        expect(withRo("서울")).toBe("서울로");
        expect(withRo("Claude")).toBe("Claude로");
    });

    it("받침이 있는 이름 뒤에는 「을」, 없거나 한글이 아니면 「를」을 붙인다", () =>
    {
        expect(withEul("동료")).toBe("동료를");
        expect(withEul("이웃")).toBe("이웃을");
        expect(withEul("Claude")).toBe("Claude를");
    });
});
