import { describe, expect, it } from "vitest";

import { nextRunsAt, triggerLabel } from "./labels";

/**
 * 실행 기록의 배지. 무엇이 배포된 에이전트를 실행했는지를 한두 마디로 적는다.
 */
describe("실행을 실행 계기", () =>
{
    it("스케줄러 · 웹훅 · 수동은 그 이름이고, 앱 이벤트와 앱이 요청한 실행는 앱을 붙이며 이벤트의 이름은 붙이지 않는다", () =>
    {
        expect(triggerLabel("schedule")).toBe("스케줄러");
        expect(triggerLabel("webhook", undefined, "push_1")).toBe("웹훅");
        expect(triggerLabel("manual")).toBe("수동");
        expect(triggerLabel("webhook", { type: "app_event", appName: "할 일 카드", event: "card.added" }, "sample/1")).toBe("앱 이벤트 · 할 일 카드");
        expect(triggerLabel("webhook", { type: "app_schedule", appName: "할 일 카드" }, "app-schedule/1")).toBe("앱이 요청한 실행 · 할 일 카드");
    });

    it("걷힌 하루 끝 정리(10c-4)와 스레드 실행하기(10c-2)의 옛 실행은 웹훅으로 읽는다", () =>
    {
        expect(triggerLabel("webhook", undefined, "channel/team:t1/daily/2026-11-05")).toBe("웹훅");
        expect(triggerLabel("webhook", undefined, "channel/project:p1/daily/2026-11-05")).toBe("웹훅");
        expect(triggerLabel("webhook", undefined, "channel/team:t1/thread/s1/0")).toBe("웹훅");
    });
});

/**
 * 일정의 다음 실행 여럿.
 */
describe("다음 실행 여럿", () =>
{
    it("그리기 전(now 가 0)에는 셈하지 않고, 그 뒤에는 개수만큼 이른 것부터 준다", () =>
    {
        const schedule = { expression: "0 9 * * *", timezone: "Asia/Seoul" };
        const now = Date.parse("2026-11-08T00:30:00Z");

        expect(nextRunsAt(schedule, 0, 5)).toEqual([]);
        expect(nextRunsAt(schedule, now, 3)).toEqual(["2026-11-09T00:00:00.000Z", "2026-11-10T00:00:00.000Z", "2026-11-11T00:00:00.000Z"]);
    });
});
