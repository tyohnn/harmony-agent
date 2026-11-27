import { describe, expect, it } from "vitest";

import type { ScheduledWorkflow, WorkflowAppSubscription } from "./workflow-record";
import { workflowDueAt, workflowScheduleIssue, workflowSubscriptionPlan, workflowTriggerInput } from "./workflow-trigger";

const GRACE = 90_000;

const scheduled = (schedules: ScheduledWorkflow["schedules"], updatedAt = "2026-11-27T00:00:00.000Z"): ScheduledWorkflow => ({
    workflow: { id: "w", tenantId: "t", projectId: "p", name: "아침 알림", version: 1, enabled: true, createdAt: "2026-11-26T00:00:00.000Z", updatedAt },
    schedules,
});

const daily = (hour: number, timeZone = "Asia/Seoul") => ({ kind: "schedule", cron: `0 ${hour} * * *`, timeZone }) as const;

describe("워크플로의 트리거", () =>
{
    it("일정은 유예 안에 온 마지막 시각 하나만 짚고, 그 시각이 지나 유예를 넘기면 짚지 않는다", () =>
    {
        // 서울 9시는 UTC 0시다
        expect(workflowDueAt(scheduled([daily(9)], "2026-11-26T00:00:00.000Z"), new Date("2026-11-27T00:00:30.000Z"), GRACE)?.toISOString()).toBe("2026-11-27T00:00:00.000Z");
        expect(workflowDueAt(scheduled([daily(9)], "2026-11-26T00:00:00.000Z"), new Date("2026-11-27T00:05:00.000Z"), GRACE)).toBeUndefined();
    });

    it("올리거나 다시 켠 때보다 앞선 시각은 짚지 않는다", () =>
    {
        expect(workflowDueAt(scheduled([daily(9)], "2026-11-27T00:00:10.000Z"), new Date("2026-11-27T00:00:30.000Z"), GRACE)).toBeUndefined();
    });

    it("일정이 여럿이면 가장 늦게 온 시각 하나를 짚는다", () =>
    {
        const both = scheduled([{ kind: "schedule", cron: "* * * * *", timeZone: "UTC" }, daily(9)], "2026-11-26T00:00:00.000Z");

        expect(workflowDueAt(both, new Date("2026-11-27T00:00:30.000Z"), GRACE)?.toISOString()).toBe("2026-11-27T00:00:00.000Z");
        expect(workflowDueAt(both, new Date("2026-11-27T00:01:30.000Z"), GRACE)?.toISOString()).toBe("2026-11-27T00:01:00.000Z");
    });

    it("읽지 못하는 cron 과 없는 시간대의 일정은 짚지 않고, 올릴 때 고칠 곳으로 알린다", () =>
    {
        const broken = scheduled([{ kind: "schedule", cron: "0 25 * * *", timeZone: "UTC" }, daily(9, "Mars/Olympus")], "2026-11-26T00:00:00.000Z");

        expect(workflowDueAt(broken, new Date("2026-11-27T00:00:30.000Z"), GRACE)).toBeUndefined();
        expect(workflowScheduleIssue({ kind: "schedule", cron: "0 25 * * *", timeZone: "UTC" })).toBe("bad_cron");
        expect(workflowScheduleIssue(daily(9, "Mars/Olympus"))).toBe("bad_timezone");
        expect(workflowScheduleIssue(daily(9))).toBeUndefined();
    });

    it("일정이 연 실행의 입력은 trigger 와 예정 시각이고, 웹훅이 연 실행의 입력은 trigger 와 본문(JSON 이면 읽은 값, 아니면 글)이다", () =>
    {
        expect(workflowTriggerInput({ scheduledAt: new Date("2026-11-27T00:00:00.000Z") })).toEqual({ trigger: "schedule", scheduledAt: "2026-11-27T00:00:00.000Z" });
        expect(workflowTriggerInput({ body: "{\"order\":7}" })).toEqual({ trigger: "webhook", body: { order: 7 } });
        expect(workflowTriggerInput({ body: "order=7" })).toEqual({ trigger: "webhook", body: "order=7" });
        expect(workflowTriggerInput({ body: "" })).toEqual({ trigger: "webhook", body: "" });
    });

    it("앱 이벤트가 연 실행의 입력은 trigger · 앱 · 이벤트와 앱이 보낸 data 이고, data 가 없으면 null 이다", () =>
    {
        const body = JSON.stringify({ eventId: "evt_1", name: "card.added", timestamp: "2026-11-27T00:00:00.000Z", data: { card: { id: "milk" } } });

        expect(workflowTriggerInput({ app: "todo", event: "card.added", body })).toEqual({ trigger: "app_event", app: "todo", event: "card.added", data: { card: { id: "milk" } } });
        expect(workflowTriggerInput({ app: "todo", event: "card.added", body: "{\"eventId\":\"evt_2\"}" })).toEqual({ trigger: "app_event", app: "todo", event: "card.added", data: null });
    });

    it("켜진 워크플로는 지금 버전의 appEvent 마다 구독을 하나 두고(받아 주지 않은 구독은 다시 신청), 빠진 이름의 구독과 꺼진 워크플로의 구독은 뗀다", () =>
    {
        const row = (event: string, status: WorkflowAppSubscription["status"] = "active"): WorkflowAppSubscription =>
            ({ id: event, tenantId: "t", workflowId: "w", appId: "todo", event, status, createdAt: "2026-11-27T00:00:00.000Z", updatedAt: "2026-11-27T00:00:00.000Z" });
        const triggers = [
            { kind: "app_event", app: "todo", event: "card.added" },
            { kind: "app_event", app: "todo", event: "card.added" },
            { kind: "app_event", app: "todo", event: "card.moved" },
            { kind: "app_event", app: "todo", event: "card.done" },
            { kind: "webhook" },
        ] as const;
        const existing = [row("card.added"), row("card.moved", "pending"), row("card.gone")];

        expect(workflowSubscriptionPlan({ enabled: true, triggers }, existing)).toEqual({
            open: [{ app: "todo", event: "card.moved" }, { app: "todo", event: "card.done" }],
            drop: [row("card.gone")],
        });
        expect(workflowSubscriptionPlan({ enabled: false, triggers }, existing)).toEqual({ open: [], drop: existing });
    });
});
