import { describe, expect, it } from "vitest";

import { triggerLabel } from "./labels";

/**
 * 실행 기록의 배지. 무엇이 배포를 깨웠는지를 한두 마디로 적는다.
 */
describe("실행을 깨운 것", () =>
{
    it("일정 · 웹훅 · 수동은 그 이름이고, 앱 이벤트는 앱과 사건을, 앱이 청한 깨우기는 앱을 붙인다", () =>
    {
        expect(triggerLabel("schedule")).toBe("일정");
        expect(triggerLabel("webhook", undefined, "push_1")).toBe("웹훅");
        expect(triggerLabel("manual")).toBe("수동");
        expect(triggerLabel("webhook", { type: "app_event", appName: "할 일 카드", event: "card.added" }, "sample/1")).toBe("앱 이벤트 · 할 일 카드 · card.added");
        expect(triggerLabel("webhook", { type: "app_schedule", appName: "할 일 카드" }, "app-schedule/1")).toBe("앱이 청한 깨우기 · 할 일 카드");
    });

    it("채널의 하루 끝 정리가 코디네이터의 채널 세션을 깨웠으면 채널 머리의 단추와 같은 「팀장의 하루」 · 「진행 담당의 하루」다. 걷힌 스레드 깨우기의 옛 번호는 웹훅으로 읽는다", () =>
    {
        expect(triggerLabel("webhook", undefined, "channel/team:t1/daily/2026-11-05")).toBe("팀장의 하루");
        expect(triggerLabel("webhook", undefined, "channel/project:p1/daily/2026-11-05")).toBe("진행 담당의 하루");
        expect(triggerLabel("webhook", undefined, "channel/team:t1/thread/s1/0")).toBe("웹훅");
    });
});
