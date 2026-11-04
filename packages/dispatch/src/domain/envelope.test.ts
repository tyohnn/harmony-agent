import { describe, expect, it } from "vitest";

import { DEFAULT_RETRY, isClaimable, isStale, settle, type Envelope } from "./envelope.ts";

const NOW = "2026-10-30T10:00:00.000Z";

const at = (minutes: number): string => new Date(Date.parse(NOW) + minutes * 60 * 1000).toISOString();

const envelope = (patch: Partial<Envelope>): Pick<Envelope, "status" | "notBefore" | "claimedAt" | "createdAt"> => ({
    status: "pending",
    notBefore: NOW,
    claimedAt: null,
    createdAt: NOW,
    ...patch,
});

describe("집을 수 있는 봉투", () =>
{
    it("pending 이고 다음에 해 볼 때가 지난 봉투를 집는다", () =>
    {
        expect(isClaimable(envelope({ notBefore: at(-1) }), NOW)).toBe(true);
        expect(isClaimable(envelope({ notBefore: NOW }), NOW)).toBe(true);
    });

    it("다음에 해 볼 때가 아직 오지 않은 봉투는 집지 않는다", () =>
    {
        expect(isClaimable(envelope({ notBefore: at(1) }), NOW)).toBe(false);
    });

    it("sending 인 채 10분이 지난 봉투는 발송기가 멈춘 것으로 보고 다시 집는다", () =>
    {
        expect(isClaimable(envelope({ status: "sending", claimedAt: at(-11) }), NOW)).toBe(true);
    });

    it("sending 인 채 10분이 안 된 봉투는 집지 않는다", () =>
    {
        expect(isClaimable(envelope({ status: "sending", claimedAt: at(-9) }), NOW)).toBe(false);
        expect(isClaimable(envelope({ status: "sending", claimedAt: at(-10) }), NOW)).toBe(false);
    });

    it("sent · skipped · dead 는 집지 않는다", () =>
    {
        for (const status of ["sent", "skipped", "dead"] as const)
        {
            expect(isClaimable(envelope({ status, notBefore: at(-60) }), NOW)).toBe(false);
        }
    });
});

describe("보낸 답으로 봉투 닫기", () =>
{
    it("보냈으면 sent 로 닫는다", () =>
    {
        expect(settle({ kind: "sent", result: { id: "m1" } }, 1, NOW)).toEqual({ kind: "sent", result: { id: "m1" } });
        expect(settle({ kind: "sent" }, 1, NOW)).toEqual({ kind: "sent", result: null });
    });

    it("처리기가 보낼 까닭이 없다고 하면 skipped 로 닫는다", () =>
    {
        expect(settle({ kind: "skip", reason: "취소한 청구서" }, 1, NOW)).toEqual({ kind: "skipped", reason: "취소한 청구서" });
    });

    it("받는 쪽이 거절했으면 다시 해 보지 않고 dead 로 닫는다", () =>
    {
        expect(settle({ kind: "rejected", message: "422" }, 1, NOW)).toEqual({ kind: "dead", error: "422" });
    });

    it("닿지 못했으면 정책의 다음 간격 뒤로 미뤄 pending 으로 돌린다", () =>
    {
        expect(settle({ kind: "failed", message: "503" }, 2, NOW)).toEqual({ kind: "retry", notBefore: at(5), error: "503" });
    });

    it("정책의 간격을 다 쓴 뒤에 또 깨지면 dead 로 닫는다", () =>
    {
        expect(settle({ kind: "failed", message: "503" }, 5, NOW)).toEqual({ kind: "dead", error: "503" });
    });

    it("기본 정책은 1분 · 5분 · 30분 · 120분 뒤에 다시 해 본다", () =>
    {
        const delays = [1, 2, 3, 4].map((attempts) =>
        {
            const settled = settle({ kind: "failed", message: "x" }, attempts, NOW, DEFAULT_RETRY);

            return settled.kind === "retry" ? (Date.parse(settled.notBefore) - Date.parse(NOW)) / 60000 : null;
        });

        expect(delays).toEqual([1, 5, 30, 120]);
    });

    it("정책을 짧게 준 종류는 그 간격만큼만 다시 해 본다", () =>
    {
        const short = { delaysMs: [60_000, 300_000] };

        expect(settle({ kind: "failed", message: "x" }, 2, NOW, short).kind).toBe("retry");
        expect(settle({ kind: "failed", message: "x" }, 3, NOW, short).kind).toBe("dead");
    });
});

describe("오래된 봉투", () =>
{
    it("쌓은 지 하루가 지난 봉투는 오래된 것이다", () =>
    {
        expect(isStale(envelope({ createdAt: at(-24 * 60 - 1) }), NOW)).toBe(true);
        expect(isStale(envelope({ createdAt: at(-24 * 60) }), NOW)).toBe(false);
    });

    it("미뤄진 봉투도 처음 쌓은 때부터 센다", () =>
    {
        expect(isStale(envelope({ createdAt: at(-25 * 60), notBefore: at(-1) }), NOW)).toBe(true);
    });
});
