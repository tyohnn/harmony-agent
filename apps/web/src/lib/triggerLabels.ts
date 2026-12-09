/**
 * 트리거 종류의 이름(2026-11-18, 사람이 정한 말). 에이전트 정의의 트리거와 프로젝트의 트리거가 같은 이름을 쓴다.
 */
export type TriggerKind = "schedule" | "webhook" | "app_event";

export const triggerKindLabel = (kind: TriggerKind): string =>
{
    switch (kind)
    {
        case "schedule":
            return "스케줄러";
        case "webhook":
            return "웹훅";
        case "app_event":
            return "앱 이벤트";
    }
};

/** 앱 이벤트 줄의 구독 배지. 꺼진 줄에는 배지가 없다 */
export const subscriptionLabel = (trigger: { readonly kind: TriggerKind; readonly enabled: boolean; readonly subscription?: "pending" | "active" }): string | undefined =>
{
    if (trigger.kind !== "app_event" || !trigger.enabled)
    {
        return undefined;
    }

    return trigger.subscription === "active" ? "구독 중" : "구독 확인 중";
};
