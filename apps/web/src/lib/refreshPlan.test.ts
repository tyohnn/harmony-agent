import { describe, expect, it } from "vitest";

import { REFRESH_GAP_MS, refreshDelay, SETTLE_MS } from "./refreshPlan";

describe("바뀌었다는 신호의 다시 그리기", () =>
{
    it("처음 온 신호는 가까이 올 다른 신호를 모으는 동안만 기다린다", () =>
    {
        expect(refreshDelay(10_000, undefined)).toBe(SETTLE_MS);
    });

    it("방금 다시 그렸으면 다시 그리기 사이를 띄울 때까지 기다린다", () =>
    {
        expect(refreshDelay(10_000, 9_800)).toBe(9_800 + REFRESH_GAP_MS - 10_000);
    });

    it("다시 그린 지 오래면 모으는 시간만 기다린다", () =>
    {
        expect(refreshDelay(10_000, 1_000)).toBe(SETTLE_MS);
    });
});
