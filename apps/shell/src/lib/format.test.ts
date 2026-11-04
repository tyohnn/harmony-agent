import { describe, expect, it } from "vitest";

import { elapsed, tokens, usageLine } from "./format";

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
});
