import { describe, expect, it } from "vitest";

import { acceptsTrigger, announcesRun, hookMessage, outboundEvent, pausesOn, runEventType, statusAfter, statusEventType, validSchedule } from "./deployment";

/**
 * 배포된 에이전트의 실행하기(8단계). 상태(활성 · 일시 중지 · 보관) · 웹훅의 말 · 밖으로 내는 이벤트의 이름을 순수 함수로 잰다.
 * 모양은 Managed Agents 의 예약 배포와 그 웹훅 이벤트를 따른다.
 */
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

    it("수동 실행은 보관하기 전까지 늘 되고, 일정과 웹훅은 활성일 때만 실행한다", () =>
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

    it("밖으로 내는 이벤트는 Managed Agents 의 이름이고 번호와 종류만 싣으며, 수동 실행은 알리지 않는다", () =>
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
