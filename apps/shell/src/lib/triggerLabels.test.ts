import { describe, expect, it } from "vitest";

import { subscriptionLabel, triggerKindLabel, type TriggerKind } from "./triggerLabels";

describe("트리거의 이름", () =>
{
    it("트리거 종류는 스케줄러 · 웹훅 · 앱 이벤트로 부른다", () =>
    {
        const kinds: ReadonlyArray<TriggerKind> = ["schedule", "webhook", "app_event"];

        expect(kinds.map(triggerKindLabel)).toEqual(["스케줄러", "웹훅", "앱 이벤트"]);
    });

    it("켜진 앱 이벤트 줄만 구독 배지를 달고, 구독이 active 가 아니면 확인 중이다", () =>
    {
        expect(subscriptionLabel({ kind: "app_event", enabled: true, subscription: "active" })).toBe("구독 중");
        expect(subscriptionLabel({ kind: "app_event", enabled: true })).toBe("구독 확인 중");
        expect(subscriptionLabel({ kind: "app_event", enabled: false })).toBeUndefined();
        expect(subscriptionLabel({ kind: "webhook", enabled: true })).toBeUndefined();
    });
});
