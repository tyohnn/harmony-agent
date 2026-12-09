import { describe, expect, it } from "vitest";

import { cronLine, cronText, nextRunText, presetOf, readCronLine, triggerLine, triggerTitle, withPreset, type ScheduledTrigger } from "./scheduledTriggers";

const schedule = (patch: Partial<ScheduledTrigger> = {}): ScheduledTrigger =>
    ({ kind: "schedule", agentName: "리서처", message: "Sentry 오류 점검\n자세한 절차", enabled: true, cron: "17 9,15 * * *", timezone: "Asia/Seoul", ...patch });

describe("프로젝트 「예정됨」 탭의 글", () =>
{
    it("제목은 보낼 말의 첫 줄이고, 말이 비었으면 「{에이전트} {종류}」다 — 트리거에는 이름 칸이 없어서", () =>
    {
        expect(triggerTitle(schedule())).toBe("Sentry 오류 점검");
        expect(triggerTitle(schedule({ message: "\n  \n두 번째 줄" }))).toBe("두 번째 줄");
        expect(triggerTitle(schedule({ kind: "webhook", message: "" }))).toBe("리서처 웹훅");
    });

    it("일정은 「매일 오후 11:00」 · 「평일 오전 8:52」 · 「매시간」으로 읽고, 하루 여러 번이면 시각을 늘어놓은 뒤 날을 붙이며, 읽지 못하는 꼴은 식 그대로다", () =>
    {
        expect(cronText("0 23 * * *")).toBe("매일 오후 11:00");
        expect(cronText("52 8 * * 1-5")).toBe("평일 오전 8:52");
        expect(cronText("4 * * * *")).toBe("매시간");
        expect(cronText("17 9,15 * * *")).toBe("오전 9:17, 오후 3:17, 매일");
        expect(cronText("0 0,12 * * 1")).toBe("오전 12:00, 오후 12:00, 매주 월요일");
        expect(cronText("*/5 9-19 * * 1-5")).toBe("*/5 9-19 * * 1-5");
    });

    it("다음 실행은 그 일정의 시간대로 날을 세어 「오늘」 · 「내일」, 그 뒤면 「12월 14일 (월)」로 쓴다", () =>
    {
        const now = Date.parse("2026-12-09T08:00:00Z"); // 서울 17:00

        expect(nextRunText("2026-12-09T09:04:00Z", now, "Asia/Seoul")).toBe("오늘, 오후 6:04");
        expect(nextRunText("2026-12-10T00:17:00Z", now, "Asia/Seoul")).toBe("내일, 오전 9:17");
        expect(nextRunText("2026-12-13T23:43:00Z", now, "Asia/Seoul")).toBe("12월 14일 (월), 오전 8:43");
    });

    it("줄의 둘째 줄은 스케줄러면 일정과 다음 실행, 꺼 두었으면 「일시 중지됨」이고, 다음 실행을 모르면 일정만 선다", () =>
    {
        expect(triggerLine(schedule(), "내일, 오전 9:17")).toBe("오전 9:17, 오후 3:17, 매일 · 다음 실행: 내일, 오전 9:17");
        expect(triggerLine(schedule({ enabled: false }), "내일, 오전 9:17")).toBe("오전 9:17, 오후 3:17, 매일 · 일시 중지됨");
        expect(triggerLine(schedule(), undefined)).toBe("오전 9:17, 오후 3:17, 매일");
    });

    it("웹훅 줄은 맡은 에이전트를, 앱 이벤트 줄은 앱 · 이벤트 이름과 구독 상태를 싣는다", () =>
    {
        expect(triggerLine(schedule({ kind: "webhook" }), undefined)).toBe("웹훅 · 리서처");
        expect(triggerLine(schedule({ kind: "webhook", enabled: false }), undefined)).toBe("웹훅 · 리서처 · 일시 중지됨");
        expect(triggerLine(schedule({ kind: "app_event", appId: "todo-events", eventName: "card.added", subscription: "active" }), undefined)).toBe("앱 이벤트 · todo-events · card.added · 구독 중");
        expect(triggerLine(schedule({ kind: "app_event", appId: "todo-events", eventName: "card.added", enabled: false }), undefined)).toBe("앱 이벤트 · todo-events · card.added · 일시 중지됨");
    });

    it("일정은 `CRON_TZ=<시간대> <식>` 한 줄로 고치고, `CRON_TZ=` 를 지우면 시간대는 그대로 둔다", () =>
    {
        expect(cronLine("17 9,15 * * *", "Asia/Seoul")).toBe("CRON_TZ=Asia/Seoul 17 9,15 * * *");
        expect(readCronLine("CRON_TZ=UTC  0 9 * * 1-5 ", "Asia/Seoul")).toEqual({ cron: "0 9 * * 1-5", timezone: "UTC" });
        expect(readCronLine("0 9 * * *", "Asia/Seoul")).toEqual({ cron: "0 9 * * *", timezone: "Asia/Seoul" });
    });

    it("고르기는 식의 꼴을 읽고(매분 · 여러 시각은 「사용자 지정」), 바꾸면 지금 식의 시각을 이어 가며 「사용자 지정」은 식을 그대로 둔다", () =>
    {
        expect(presetOf("0 23 * * *")).toBe("day");
        expect(presetOf("* * * * *")).toBe("custom");
        expect(presetOf("17 9,15 * * *")).toBe("custom");
        expect(withPreset("30 14 * * *", "weekdays")).toBe("30 14 * * 1-5");
        expect(withPreset("30 14 * * *", "hour")).toBe("30 * * * *");
        expect(withPreset("17 9,15 * * *", "custom")).toBe("17 9,15 * * *");
    });
});
