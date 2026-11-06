import { describe, expect, it } from "vitest";

import { nextWakeAt, planWake } from "./session-wake";

describe("세션의 다시 깨우기 계획", () =>
{
    const now = new Date("2026-11-06T03:00:20.000Z");

    it("몇 분 뒤는 분의 경계로 올린 때 하나다", () =>
    {
        expect(planWake({ delayMinutes: 30 }, now)).toEqual({ ok: true, at: "2026-11-06T03:31:00.000Z" });
    });

    it("되풀이는 다음 실행과 7일 뒤 끝나는 때를 든다. 끝나는 때를 넘는 다음 때는 없다", () =>
    {
        const plan = planWake({ cron: "0 9 * * *", timezone: "Asia/Seoul" }, now);

        expect(plan).toEqual({ ok: true, at: "2026-11-07T00:00:00.000Z", schedule: { expression: "0 9 * * *", timezone: "Asia/Seoul" }, expiresAt: "2026-11-13T03:00:20.000Z" });
        expect(nextWakeAt({ schedule: { expression: "0 9 * * *", timezone: "Asia/Seoul" }, expiresAt: "2026-11-13T03:00:20.000Z" }, new Date("2026-11-12T00:00:00.000Z"))).toBe("2026-11-13T00:00:00.000Z");
        expect(nextWakeAt({ schedule: { expression: "0 9 * * *", timezone: "Asia/Seoul" }, expiresAt: "2026-11-13T03:00:20.000Z" }, new Date("2026-11-13T00:00:00.000Z"))).toBeUndefined();
        expect(nextWakeAt({}, now)).toBeUndefined();
    });

    it("때를 하나만 받고 범위 밖은 까닭과 함께 거절한다", () =>
    {
        expect(planWake({}, now)).toEqual({ ok: false, reason: "no_time" });
        expect(planWake({ delayMinutes: 5, cron: "* * * * *" }, now)).toEqual({ ok: false, reason: "both" });
        expect(planWake({ delayMinutes: 0 }, now)).toEqual({ ok: false, reason: "too_soon" });
        expect(planWake({ delayMinutes: 20_000 }, now)).toEqual({ ok: false, reason: "too_late" });
        expect(planWake({ cron: "아침" }, now)).toEqual({ ok: false, reason: "bad_cron" });
        expect(planWake({ cron: "0 9 * * *", timezone: "달/나라" }, now)).toEqual({ ok: false, reason: "bad_timezone" });
    });
});
