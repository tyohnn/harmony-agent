import type { AppEventSource, AppScheduleSource } from "@os-playground/apps";

import { parseCron, validTimezone, type Schedule } from "./cron";

/**
 * 고용한 에이전트의 실행하기(8단계). Managed Agents 의 예약 배포를 따른다.
 *
 * - **상태**: `active` · `paused` · `archived`. 멈추면 `paused_reason` 이 남고(`manual` 이나 실패), 되살리면 삭제된다. 보관은 끝이라
 *   더 바꾸지 못한다.
 * - **실행**: 세션을 열었는지로 끝나고(연 세션이나 오류, `RunOutcome`) 따로 기록하지 않는다. 실행은 연 세션으로 보인다.
 *   실행 기록(`deployment_run`)은 2026-11-19 에 지웠다.
 * - **이벤트**: 밖으로 알리는 이벤트는 Managed Agents 웹훅의 이름(`deployment.*`)을 쓰고 번호와 종류만 싣는다.
 *
 * ⚠ **앱이 실행하기는 우리가 더했다.** Managed Agents 에는 없다. 「앱이 먼저 실행하기」를 시연하려는 것이라 사람이 호출하지 않은
 *    실행하기로 다룬다: 활성일 때만 실행한다.
 * ⚠ **멈춰도 수동 실행은 된다**(Managed Agents 와 같다). 멈춤은 사람이 호출하지 않은 실행하기(앱)만 막는다.
 * ⚠ **스케줄러 · 들어오는 웹훅 · 앱 이벤트는 프로젝트의 트리거로 옮겼다**(2026-11-18, `project-trigger.ts`). 고용한 에이전트의 실행은 「지금 실행」(`manual`)과
 *    앱이 청한 재실행(`app`)만 남는다.
 */
export type DeploymentStatus = "active" | "paused" | "archived";

export interface RunError
{
    readonly type: string;
    readonly message: string;
}

export type PausedReason = { readonly type: "manual" } | { readonly type: "error"; readonly error: RunError };

/** 실행한 것. 「지금 실행」(`manual`)과 앱이 청한 재실행(`app`)이다 */
export type RunTrigger = "manual" | "app";

/**
 * 실행을 실행한 것이 설치한 앱일 때 그 앱. 앱이 청한 재실행(9단계의 `schedule`)이고, 2026-11-18 전에 적은 MCP Events 의 이벤트(8b)도 읽는다.
 * 모양은 앱의 도메인(`@os-playground/apps`)이 정한다.
 */
export type RunSource = AppEventSource | AppScheduleSource;

/** 실행의 결과. 연 세션이나 열지 못한 이유다 */
export type RunOutcome = { readonly sessionId: string } | { readonly error: RunError };

export type StatusAction = "pause" | "unpause" | "archive";

export interface StatusChange
{
    readonly status: DeploymentStatus;
    /** `null` 이면 이유를 삭제한다 */
    readonly pausedReason: PausedReason | null;
}

/** 상태를 바꾼 결과. 보관한 고용한 에이전트는 바꾸지 못해 `undefined` 다 */
export const statusAfter = (current: DeploymentStatus, action: StatusAction, reason: PausedReason = { type: "manual" }): StatusChange | undefined =>
{
    if (current === "archived")
    {
        return undefined;
    }

    switch (action)
    {
        case "pause":
            return { status: "paused", pausedReason: reason };
        case "unpause":
            return { status: "active", pausedReason: null };
        case "archive":
            return { status: "archived", pausedReason: null };
    }
};

export const acceptsTrigger = (status: DeploymentStatus, trigger: RunTrigger): boolean =>
    trigger === "manual" ? status !== "archived" : status === "active";

export const validSchedule = (schedule: Schedule): boolean => parseCron(schedule.expression) !== undefined && validTimezone(schedule.timezone);

/** 웹훅으로 깬 세션에 보낼 말. 본문의 `message` 가 먼저이고, 없으면 고용한 에이전트의 초기 메시지다. 둘 다 없으면 `undefined` */
export const hookMessage = (initialMessage: string | undefined, payload: unknown): string | undefined =>
{
    if (typeof payload === "object" && payload !== null && "message" in payload && typeof payload.message === "string" && payload.message.trim() !== "")
    {
        return payload.message.trim();
    }

    const fallback = initialMessage?.trim() ?? "";

    return fallback === "" ? undefined : fallback;
};

export const DEPLOYMENT_EVENT_TYPES = ["deployment.paused", "deployment.unpaused", "deployment.archived"] as const;

export type DeploymentEventType = typeof DEPLOYMENT_EVENT_TYPES[number];

export const statusEventType = (action: StatusAction): DeploymentEventType =>
{
    switch (action)
    {
        case "pause":
            return "deployment.paused";
        case "unpause":
            return "deployment.unpaused";
        case "archive":
            return "deployment.archived";
    }
};

/**
 * 밖으로 내는 이벤트 하나. Managed Agents 웹훅의 봉투와 같은 모양(snake_case)이고 번호와 종류만 싣는다. 받는 쪽이 그 번호로 다시 읽는다.
 * 워크스페이스 자리에는 테넌트를 싣는다.
 */
export interface OutboundEvent
{
    readonly type: "event";
    readonly id: string;
    readonly created_at: string;
    readonly data: { readonly type: DeploymentEventType; readonly id: string; readonly tenant_id: string };
}

export const outboundEvent = (event: { readonly id: string; readonly type: DeploymentEventType; readonly subject: string; readonly tenantId: string; readonly now: Date }): OutboundEvent => ({
    type: "event",
    id: event.id,
    created_at: event.now.toISOString(),
    data: { type: event.type, id: event.subject, tenant_id: event.tenantId },
});
