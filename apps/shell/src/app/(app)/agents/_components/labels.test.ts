import { describe, expect, it } from "vitest";

import { nextRunsAt } from "./labels";

/**
 * 일정의 다음 실행 여럿.
 */
describe("다음 실행 여럿", () =>
{
    it("그리기 전(now 가 0)에는 셈하지 않고, 그 뒤에는 개수만큼 이른 것부터 준다", () =>
    {
        const schedule = { expression: "0 9 * * *", timezone: "Asia/Seoul" };
        const now = Date.parse("2026-11-08T00:30:00Z");

        expect(nextRunsAt(schedule, 0, 5)).toEqual([]);
        expect(nextRunsAt(schedule, now, 3)).toEqual(["2026-11-09T00:00:00.000Z", "2026-11-10T00:00:00.000Z", "2026-11-11T00:00:00.000Z"]);
    });
});
