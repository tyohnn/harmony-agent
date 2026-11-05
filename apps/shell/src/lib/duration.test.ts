import { describe, expect, it } from "vitest";

import { taskDuration } from "./duration";

describe("백그라운드 작업의 걸린 시간", () =>
{
    it("1초가 안 되면 「1초 미만」이다", () =>
    {
        expect(taskDuration(0)).toBe("1초 미만");
        expect(taskDuration(999)).toBe("1초 미만");
        expect(taskDuration(-50)).toBe("1초 미만");
    });

    it("1분이 안 되면 초만, 넘으면 분과 초, 한 시간을 넘으면 시간과 분으로 적는다", () =>
    {
        expect(taskDuration(7_400)).toBe("7초");
        expect(taskDuration(87_000)).toBe("1분 27초");
        expect(taskDuration(3_725_000)).toBe("1시간 2분");
    });
});
