import { describe, expect, it } from "vitest";

import { acceptsTrigger, announcesRun, dueAt, hookMessage, outboundEvent, pausesOn, runEventType, statusAfter, statusEventType, validSchedule } from "./deployment";

/**
 * 배포의 실행하기(8단계). 상태(활성 · 일시 중지 · 보관) · 예약 실행 시각 · 웹훅의 말 · 밖으로 내는 이벤트의 이름을 순수 함수로 테스트한다.
 * 모양은 Managed Agents 의 예약 배포와 그 웹훅 이벤트를 따른다.
 */
const GRACE = 90_000;

const deployment = (extra: Partial<Parameters<typeof dueAt>[0]> = {}): Parameters<typeof dueAt>[0] => ({
    status: "active",
    schedule: { type: "cron", expression: "0 9 * * *", timezone: "Asia/Seoul" },
    hiredAt: "2026-11-04T00:00:00.000Z",
    ...extra,
});

describe("배포의 실행하기", () =>
{
    it("멈추면 이유가 남고 되살리면 삭제되며, 보관한 배포는 더 바꾸지 못한다", () =>
    {
        const error = { type: "initial_message_missing_error", message: "초기 메시지가 없어요." };

        expect(statusAfter("active", "pause")).toEqual({ status: "paused", pausedReason: { type: "manual" } });
        expect(statusAfter("active", "pause", { type: "error", error })).toEqual({ status: "paused", pausedReason: { type: "error", error } });
        expect(statusAfter("paused", "unpause")).toEqual({ status: "active", pausedReason: null });
        expect(statusAfter("paused", "archive")).toEqual({ status: "archived", pausedReason: null });
        expect(statusAfter("archived", "unpause")).toBeUndefined();
        expect(statusAfter("archived", "archive")).toBeUndefined();
    });

    it("수동 실행은 보관하기 전까지 항상 되고, 일정과 웹훅은 활성일 때만 실행한다", () =>
    {
        expect((["active", "paused", "archived"] as const).map((status) => acceptsTrigger(status, "manual"))).toEqual([true, true, false]);
        expect(acceptsTrigger("active", "schedule")).toBe(true);
        expect(acceptsTrigger("paused", "schedule")).toBe(false);
        expect(acceptsTrigger("paused", "webhook")).toBe(false);
        expect(acceptsTrigger("archived", "webhook")).toBe(false);
    });

    it("일정은 cron 과 시간대를 둘 다 읽을 수 있을 때만 받는다", () =>
    {
        expect(validSchedule({ expression: "0 9 * * 1-5", timezone: "Asia/Seoul" })).toBe(true);
        expect(validSchedule({ expression: "0 9 * *", timezone: "Asia/Seoul" })).toBe(false);
        expect(validSchedule({ expression: "0 9 * * *", timezone: "서울" })).toBe(false);
    });

    it("예약 실행은 고용한 뒤 · 상태를 바꾼 뒤 · 유예 안의 마지막 시각 하나만 선택하고, 멈췄거나 일정이 없으면 선택하지 않는다", () =>
    {
        // 09:00 KST 는 00:00Z 다
        const now = new Date("2026-11-05T00:00:20.000Z");

        expect(dueAt(deployment(), now, GRACE)?.toISOString()).toBe("2026-11-05T00:00:00.000Z");
        expect(dueAt(deployment({ hiredAt: "2026-11-05T00:00:10.000Z" }), now, GRACE)).toBeUndefined();
        expect(dueAt(deployment({ statusChangedAt: "2026-11-05T00:00:05.000Z" }), now, GRACE)).toBeUndefined();
        expect(dueAt(deployment(), new Date("2026-11-05T00:02:00.000Z"), GRACE)).toBeUndefined();
        expect(dueAt(deployment({ status: "paused" }), now, GRACE)).toBeUndefined();
        expect(dueAt({ status: "active", hiredAt: "2026-11-04T00:00:00.000Z" }, now, GRACE)).toBeUndefined();
    });

    it("웹훅의 말은 본문의 message 가 먼저이고, 없으면 초기 메시지이며, 둘 다 없으면 세우지 못한다", () =>
    {
        expect(hookMessage("README 의 오타를 고쳐 줘", { message: " PR 12 를 봐 줘 " })).toBe("PR 12 를 봐 줘");
        expect(hookMessage("README 의 오타를 고쳐 줘", { ref: "main" })).toBe("README 의 오타를 고쳐 줘");
        expect(hookMessage("README 의 오타를 고쳐 줘", "글 본문")).toBe("README 의 오타를 고쳐 줘");
        expect(hookMessage(undefined, { message: "" })).toBeUndefined();
        expect(hookMessage("  ", null)).toBeUndefined();
    });

    it("초기 메시지가 없는 예약 실행은 배포를 멈추고, 웹훅이나 수동 실행의 실패와 알 수 없는 실패는 멈추지 않는다", () =>
    {
        const missing = { type: "initial_message_missing_error", message: "초기 메시지가 없어요." };

        expect(pausesOn("schedule", missing)).toBe(true);
        expect(pausesOn("webhook", missing)).toBe(false);
        expect(pausesOn("manual", missing)).toBe(false);
        expect(pausesOn("schedule", { type: "session_create_error", message: "세션을 열지 못했어요." })).toBe(false);
    });

    it("밖으로 내는 이벤트는 Managed Agents 의 이름이고 번호와 종류만 담으며, 수동 실행은 알리지 않는다", () =>
    {
        expect(runEventType("started")).toBe("deployment_run.started");
        expect(runEventType("succeeded")).toBe("deployment_run.succeeded");
        expect(runEventType("failed")).toBe("deployment_run.failed");
        expect((["pause", "unpause", "archive"] as const).map(statusEventType)).toEqual(["deployment.paused", "deployment.unpaused", "deployment.archived"]);
        expect([announcesRun("schedule"), announcesRun("webhook"), announcesRun("manual")]).toEqual([true, true, false]);
        expect(outboundEvent({ id: "e1", type: "deployment_run.started", subject: "r1", tenantId: "t1", now: new Date("2026-11-05T00:00:00.000Z") }))
            .toEqual({ type: "event", id: "e1", created_at: "2026-11-05T00:00:00.000Z", data: { type: "deployment_run.started", id: "r1", tenant_id: "t1" } });
    });
});
