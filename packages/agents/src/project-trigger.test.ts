import { describe, expect, it } from "vitest";

import { runKey, triggerDueAt, triggerEditIssue, triggersFromTemplates, triggerTitle } from "./project-trigger";

/**
 * 프로젝트의 트리거(2026-11-18). 에이전트 정의의 트리거를 줄로 옮기는 모양, 스케줄러가 실행될 시각, 고친 줄의 검사, 스레드의 제목을 잰다.
 * 9시 KST 는 00:00Z 다.
 */
const row = { kind: "schedule" as const, enabled: true, cron: "0 9 * * *", timezone: "Asia/Seoul", createdAt: "2026-11-04T00:00:00.000Z", updatedAt: "2026-11-04T00:00:00.000Z" };

describe("프로젝트의 트리거", () =>
{
    it("에이전트 정의의 트리거 하나가 켜진 줄 하나가 되고, 웹훅 줄에는 스케줄러 칸이 없다", () =>
    {
        const ids = ["t1", "t2"];
        const made = triggersFromTemplates(
            [{ kind: "schedule", cron: " 0 9 * * * ", timezone: "Asia/Seoul", message: " 아침 정리 " }, { kind: "webhook", message: "PR 을 봐 줘" }],
            { projectId: "p", instanceId: "i" },
            { id: () => ids.shift() ?? "", now: "2026-11-18T00:00:00.000Z" },
        );

        expect(made).toEqual([
            { id: "t1", projectId: "p", instanceId: "i", kind: "schedule", message: "아침 정리", cron: "0 9 * * *", timezone: "Asia/Seoul", enabled: true, fromTemplate: true, createdAt: "2026-11-18T00:00:00.000Z" },
            { id: "t2", projectId: "p", instanceId: "i", kind: "webhook", message: "PR 을 봐 줘", enabled: true, fromTemplate: true, createdAt: "2026-11-18T00:00:00.000Z" },
        ]);
    });

    it("에이전트 정의의 앱 이벤트는 그 앱 · 이벤트를 든 꺼진 줄이 되고, 구독은 아직 없다", () =>
    {
        const made = triggersFromTemplates(
            [{ kind: "app_event", app_id: " todo ", event: " card.added ", message: " 카드를 봐 줘 " }],
            { projectId: "p", instanceId: "i" },
            { id: () => "t3", now: "2026-11-18T00:00:00.000Z" },
        );

        expect(made).toEqual([
            { id: "t3", projectId: "p", instanceId: "i", kind: "app_event", message: "카드를 봐 줘", appId: "todo", eventName: "card.added", enabled: false, fromTemplate: true, createdAt: "2026-11-18T00:00:00.000Z" },
        ]);
    });

    it("게시본으로 고용한 에이전트의 트리거는 스케줄러 · 웹훅도 꺼진 줄로 옮겨지고 받은 사람이 켠다", () =>
    {
        const ids = ["t4", "t5"];
        const made = triggersFromTemplates(
            [{ kind: "schedule", cron: "0 9 * * *", timezone: "Asia/Seoul", message: "아침 정리" }, { kind: "webhook", message: "PR 을 봐 줘" }],
            { projectId: "p", instanceId: "i" },
            { id: () => ids.shift() ?? "", now: "2026-11-23T00:00:00.000Z" },
            "listing",
        );

        expect(made.map((trigger) => [trigger.kind, trigger.enabled])).toEqual([["schedule", false], ["webhook", false]]);
    });

    it("켜진 스케줄러 줄만 유예 안의 마지막 시각에 실행되고, 고친 뒤에는 그다음 시각부터다", () =>
    {
        const nine = new Date("2026-11-05T00:00:12.000Z");

        expect(triggerDueAt(row, nine, 90_000)?.toISOString()).toBe("2026-11-05T00:00:00.000Z");
        expect(triggerDueAt({ ...row, enabled: false }, nine, 90_000)).toBeUndefined();
        expect(triggerDueAt({ ...row, kind: "webhook" }, nine, 90_000)).toBeUndefined();
        expect(triggerDueAt({ ...row, updatedAt: "2026-11-05T00:00:05.000Z" }, nine, 90_000)).toBeUndefined();
        expect(triggerDueAt(row, new Date("2026-11-05T00:05:00.000Z"), 90_000)).toBeUndefined();
    });

    it("실행 번호는 스케줄러면 예약 시각, 웹훅이면 webhook-id, 앱 이벤트면 앱이 보낸 webhook-id 다", () =>
    {
        expect(runKey({ appEventId: "msg_2" })).toBe("app_event/msg_2");
        expect(runKey({ scheduledAt: new Date("2026-11-05T00:00:00.000Z") })).toBe("schedule/2026-11-05T00:00:00.000Z");
        expect(runKey({ webhookId: "msg_1" })).toBe("webhook/msg_1");
    });

    it("고친 줄의 말은 비우지 못하고, 스케줄러는 cron 과 시간대를 읽을 수 있어야 한다", () =>
    {
        expect(triggerEditIssue({ kind: "webhook", message: "  " })).toBe("empty_message");
        expect(triggerEditIssue({ kind: "webhook", message: "봐 줘" })).toBeUndefined();
        expect(triggerEditIssue({ kind: "app_event", message: "봐 줘" })).toBeUndefined();
        expect(triggerEditIssue({ kind: "schedule", message: "정리", cron: "0 9 * *", timezone: "UTC" })).toBe("bad_cron");
        expect(triggerEditIssue({ kind: "schedule", message: "정리", cron: "0 9 * * *", timezone: "서울" })).toBe("bad_timezone");
        expect(triggerEditIssue({ kind: "schedule", message: "정리", cron: "0 9 * * *", timezone: "Asia/Seoul" })).toBeUndefined();
    });

    it("스레드의 제목은 말의 첫 줄이고 80자를 넘으면 줄인다", () =>
    {
        expect(triggerTitle("\n  PR 을 봐 줘 \n자세히")).toBe("PR 을 봐 줘");
        expect([...triggerTitle("가".repeat(100))]).toHaveLength(80);
        expect(triggerTitle("가".repeat(100)).endsWith("…")).toBe(true);
    });
});
