import type { AppEventSource, AppScheduleSource } from "@os-playground/apps";

import { latestRunIn, parseCron, validTimezone, type Schedule } from "./cron";

/**
 * 배포의 실행하기(8단계). Managed Agents 의 예약 배포를 따른다.
 *
 * - **상태**: `active` · `paused` · `archived`. 멈추면 `paused_reason` 이 남고(`manual` 이나 실패), 되살리면 삭제된다. 보관은 끝이라
 *   더 바꾸지 못한다.
 * - **실행(run)**: 실행할 때마다 한 줄이 선다. 무엇이 실행했는지(일정 · 웹훅 · 수동), 그 결과로 연 세션이나 오류를 적는다. Managed
 *   Agents 의 `deployment_run` 처럼 세션의 끝이 아니라 **세션을 열었는지**로 끝난다.
 * - **이벤트**: 밖으로 알리는 이벤트는 Managed Agents 웹훅의 이름(`deployment.*` · `deployment_run.*`)을 쓰고 번호와 종류만 싣는다.
 *
 * ⚠ **웹훅으로 실행하기는 우리가 더했다.** Managed Agents 에는 들어오는 웹훅이 없다. 「앱이 먼저 실행하기」를 시연하려는 것이라
 *    일정과 같이 사람이 호출하지 않은 실행하기로 다룬다: 활성일 때만 실행하고, 실행 이벤트를 밖으로 알린다.
 * ⚠ **멈춰도 수동 실행은 된다**(Managed Agents 와 같다). 멈춤은 사람이 호출하지 않은 실행하기(일정 · 웹훅)만 막는다.
 * ⚠ 지난 실행을 몰아서 실행하지 않는다. 실행하는 쪽이 늦으면 유예 안의 마지막 시각 하나만 실행되고, 되살린 뒤에는 그다음 시각부터 실행된다.
 */
export type DeploymentStatus = "active" | "paused" | "archived";

export interface RunError
{
    readonly type: string;
    readonly message: string;
}

export type PausedReason = { readonly type: "manual" } | { readonly type: "error"; readonly error: RunError };

/** 웹훅이 오면 새 세션을 열지, 그 배포의 마지막 세션에 이어 말할지 */
export type HookTarget = "new_session" | "latest_session";

export type RunTrigger = "schedule" | "webhook" | "manual";

export type RunStatus = "started" | "succeeded" | "failed";

/**
 * 실행을 실행한 것이 설치한 앱일 때 그 앱. MCP Events 의 이벤트(8b)이거나, 앱이 청한 재실행(9단계의 `schedule`)다. 실행한 길은 둘 다
 * 웹훅(`webhook`)과 같아서 무엇이 보냈는지를 따로 둔다. 모양은 앱의 도메인(`@os-playground/apps`)이 정한다.
 */
export type RunSource = AppEventSource | AppScheduleSource;

export interface DeploymentRun
{
    readonly id: string;
    readonly tenantId: string;
    readonly deploymentId: string;
    readonly trigger: RunTrigger;
    /** 일정이 실행한 실행의 예약 시각. 같은 시각은 한 번만 실행으로 잡힌다 */
    readonly scheduledAt?: string;
    /** 웹훅이 실행한 실행의 이벤트 번호(`webhook-id`). 다시 보낸 같은 이벤트는 실행을 다시 잡지 않는다 */
    readonly eventId?: string;
    /** 설치한 앱의 MCP Events 가 실행했으면 그 앱과 이벤트. 배포의 들어오는 웹훅이 실행했으면 없다 */
    readonly source?: RunSource;
    readonly status: RunStatus;
    readonly sessionId?: string;
    readonly error?: RunError;
    readonly startedAt: string;
    readonly settledAt?: string;
}

export type NewRun = Pick<DeploymentRun, "id" | "deploymentId" | "trigger" | "startedAt" | "scheduledAt" | "eventId" | "source">;

export type RunOutcome = { readonly sessionId: string } | { readonly error: RunError };

export type StatusAction = "pause" | "unpause" | "archive";

export interface StatusChange
{
    readonly status: DeploymentStatus;
    /** `null` 이면 이유를 삭제한다 */
    readonly pausedReason: PausedReason | null;
}

/** 상태를 바꾼 결과. 보관한 배포는 바꾸지 못해 `undefined` 다 */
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

export interface Scheduled
{
    readonly status: DeploymentStatus;
    readonly schedule?: Schedule & { readonly type: "cron" };
    readonly hiredAt: string;
    readonly statusChangedAt?: string;
}

/**
 * 지금 실행될 예약 시각. `(앞 끝, now]` 안의 마지막 시각이고, 앞 끝은 고용한 때 · 상태를 바꾼 때 · `now - graceMs` 가운데 늦은 것이다.
 *
 * ⚠ 유예는 실행하는 쪽의 간격보다 넉넉히 둔다. 30초마다 실행하면 한 번쯤 늦어도 그 시각을 놓치지 않게 90초쯤 둔다. 같은 시각을 두 번 선택하는
 *    것은 DB 가 막는다(같은 배포의 같은 예약 시각은 한 번만 실행으로 잡힌다).
 */
export const dueAt = (deployment: Scheduled, now: Date, graceMs: number): Date | undefined =>
{
    if (deployment.status !== "active" || deployment.schedule === undefined)
    {
        return undefined;
    }

    const from = Math.max(Date.parse(deployment.hiredAt), Date.parse(deployment.statusChangedAt ?? deployment.hiredAt), now.getTime() - graceMs);

    return latestRunIn(deployment.schedule, new Date(from), now);
};

/** 웹훅으로 깬 세션에 보낼 말. 본문의 `message` 가 먼저이고, 없으면 배포의 초기 메시지다. 둘 다 없으면 `undefined` */
export const hookMessage = (initialMessage: string | undefined, payload: unknown): string | undefined =>
{
    if (typeof payload === "object" && payload !== null && "message" in payload && typeof payload.message === "string" && payload.message.trim() !== "")
    {
        return payload.message.trim();
    }

    const fallback = initialMessage?.trim() ?? "";

    return fallback === "" ? undefined : fallback;
};

/** 실패한 실행하기 가운데 배포를 멈추는 것. 일정이 실행했는데 고쳐야만 다시 실행될 수 있는 실패다(Managed Agents 의 자동 일시 중지) */
const UNRECOVERABLE = ["initial_message_missing_error", "agent_missing_error", "agent_archived_error"];

export const pausesOn = (trigger: RunTrigger, error: RunError): boolean => trigger === "schedule" && UNRECOVERABLE.includes(error.type);

export const DEPLOYMENT_EVENT_TYPES = ["deployment.paused", "deployment.unpaused", "deployment.archived", "deployment_run.started", "deployment_run.succeeded", "deployment_run.failed"] as const;

export type DeploymentEventType = typeof DEPLOYMENT_EVENT_TYPES[number];

export const runEventType = (status: RunStatus): DeploymentEventType => `deployment_run.${status}`;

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

/** 실행 이벤트를 밖으로 알리는지. Managed Agents 는 예약 실행만 알리고 수동 실행은 알리지 않는다. 웹훅으로 깬 실행도 알린다 */
export const announcesRun = (trigger: RunTrigger): boolean => trigger !== "manual";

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
