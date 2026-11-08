import { describe, expect, it } from "vitest";

import type { SessionEvent } from "@os-playground/session";

import { statOf } from "./session-stats";

const finished = (overrides: Partial<Extract<SessionEvent, { kind: "session.finished" }>> = {}): SessionEvent => ({
    kind: "session.finished",
    subtype: "success",
    isError: false,
    costUsd: 0.1,
    durationMs: 2000,
    turns: 3,
    usage: { input: 100, output: 40, cacheRead: 0, cacheWrite: 0 },
    ...overrides,
});

describe("세션 수치", () =>
{
    it("차례가 끝날 때마다 비용 · 토큰 · 시간 · 턴을 더한다", () =>
    {
        const stat = statOf([finished(), finished({ costUsd: 0.2 })]);

        expect(stat.costUsd).toBeCloseTo(0.3);
        expect(stat.inputTokens).toBe(200);
        expect(stat.outputTokens).toBe(80);
        expect(stat.activeMs).toBe(4000);
        expect(stat.turns).toBe(6);
        expect(stat.errored).toBe(false);
        expect(stat.stops).toEqual({ 끝남: 2 });
    });

    it("도구는 이름마다 센다", () =>
    {
        const call = (name: string): SessionEvent => ({ kind: "tool.called", toolUseId: name + Math.random(), name, input: {} });

        expect(statOf([call("Read"), call("Read"), call("Bash")]).tools).toEqual({ Read: 2, Bash: 1 });
    });

    it("오류로 끝났거나 실패한 세션은 오류로 센다", () =>
    {
        expect(statOf([finished({ isError: true })]).errored).toBe(true);
        expect(statOf([{ kind: "session.failed", message: "x" }]).errored).toBe(true);
        expect(statOf([{ kind: "session.failed", message: "x" }]).stops).toEqual({ 실패: 1 });
    });

    it("사람이 멈춘 차례와 마감에 닿은 차례를 멈춘 까닭으로 센다", () =>
    {
        const stat = statOf([{ kind: "turn.interrupted" }, { kind: "turn.sliced", reason: "deadline", retry: [], cut: [], costUsd: 0.05 }]);

        expect(stat.stops).toEqual({ "사람이 멈춤": 1, 마감: 1 });
        expect(stat.costUsd).toBeCloseTo(0.05);
    });
});
