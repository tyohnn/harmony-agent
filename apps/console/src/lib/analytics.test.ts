import { describe, expect, it } from "vitest";

import { failureRate, shortDay } from "./analytics";

describe("애널리틱스의 텍스트", () =>
{
    it("실패율은 소수 한 자리 퍼센트이고, 호출이 없으면 대시다", () =>
    {
        expect(failureRate(1, 3)).toBe("33.3%");
        expect(failureRate(0, 10)).toBe("0%");
        expect(failureRate(0, 0)).toBe("—");
    });

    it("축의 날짜는 월.일 이다", () =>
    {
        expect(shortDay("2026-11-06")).toBe("11.6");
        expect(shortDay("2026-01-30")).toBe("1.30");
    });
});
