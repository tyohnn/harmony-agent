import { describe, expect, it } from "vitest";

import type { ScheduledWorkflow } from "./workflow-record";
import { workflowDueAt, workflowScheduleIssue, workflowTriggerInput } from "./workflow-trigger";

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
});
