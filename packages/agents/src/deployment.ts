import type { AppEventSource, AppScheduleSource } from "@os-playground/apps";

import { parseCron, validTimezone, type Schedule } from "./cron";

/**
 * 배포된 에이전트의 실행하기(8단계). Managed Agents 의 예약 배포를 따른다.
 *
 * - **상태**: `active` · `paused` · `archived`. 멈추면 `paused_reason` 이 남고(`manual` 이나 실패), 되살리면 삭제된다. 보관은 끝이라
 *   더 바꾸지 못한다.
 * - **실행(run)**: 실행할 때마다 한 줄이 선다. 무엇이 실행했는지(앱 · 수동), 그 결과로 연 세션이나 오류를 적는다. Managed
 *   Agents 의 `deployment_run` 처럼 세션의 끝이 아니라 **세션을 열었는지**로 끝난다.
 * - **이벤트**: 밖으로 알리는 이벤트는 Managed Agents 웹훅의 이름(`deployment.*` · `deployment_run.*`)을 쓰고 번호와 종류만 싣는다.
 *
 * ⚠ **앱이 실행하기는 우리가 더했다.** Managed Agents 에는 없다. 「앱이 먼저 실행하기」를 시연하려는 것이라 사람이 호출하지 않은
 *    실행하기로 다룬다: 활성일 때만 실행하고, 실행 이벤트를 밖으로 알린다.
 * ⚠ **멈춰도 수동 실행은 된다**(Managed Agents 와 같다). 멈춤은 사람이 호출하지 않은 실행하기(앱)만 막는다.
 * ⚠ **스케줄러 · 들어오는 웹훅 · 앱 이벤트는 프로젝트의 트리거로 옮겼다**(2026-11-18, `project-trigger.ts`). 배포된 에이전트의 실행은 「지금 실행」(`manual`)과
 *    앱이 청한 재실행(`app`)만 남는다. 옛 기록을 읽는 길은 `storedRun` 이다.
 */
export type DeploymentStatus = "active" | "paused" | "archived";

export interface RunError
{
    readonly type: string;
    readonly message: string;
}

export type PausedReason = { readonly type: "manual" } | { readonly type: "error"; readonly error: RunError };

/**
 * 실행한 것. DB 의 `os.deployment_run.trigger` 검사와 짝이다(`supabase/migrations/20261119006000_deployment_run_trigger_kinds.sql` 의
 * `deployment_run_trigger_check`). 한쪽을 고치면 다른 쪽도 고친다. 앱 실행(`app`)은 늘 `source` 를 든다.
 */
export const RUN_TRIGGERS = ["manual", "app"] as const;

export type RunTrigger = typeof RUN_TRIGGERS[number];

export type RunStatus = "started" | "succeeded" | "failed";

/**
 * 실행을 실행한 것이 설치한 앱일 때 그 앱. 앱이 청한 재실행(9단계의 `schedule`)이고, 2026-11-18 전에 적은 MCP Events 의 이벤트(8b)도 읽는다.
 * 모양은 앱의 도메인(`@os-playground/apps`)이 정한다.
 */
export type RunSource = AppEventSource | AppScheduleSource;

export interface DeploymentRun
{
    readonly id: string;
    readonly tenantId: string;
    readonly deploymentId: string;
    readonly trigger: RunTrigger;
    /** 앱이 실행한 실행의 이벤트 번호(`app-schedule/<번호>`). 다시 온 같은 이벤트는 실행을 다시 잡지 않는다 */
    readonly eventId?: string;
    /** 앱이 실행했으면 그 앱. 앱 실행(`app`)에만 있다 */
    readonly source?: RunSource;
    readonly status: RunStatus;
    readonly sessionId?: string;
    readonly error?: RunError;
    readonly startedAt: string;
    readonly settledAt?: string;
}

export type NewRun = Pick<DeploymentRun, "id" | "deploymentId" | "trigger" | "startedAt" | "eventId" | "source">;

/** 2026-11-18 전에 적은 실행 한 줄. 실행한 것이 스케줄러 · 웹훅일 수 있고 예약 시각을 들 수 있다 */
export type StoredRun = Omit<DeploymentRun, "trigger"> & { readonly trigger: RunTrigger | "schedule" | "webhook"; readonly scheduledAt?: string };

/**
 * 옛 실행 기록을 지금의 모양으로 읽는다. 앱이 보낸 웹훅 실행(`source` 가 있다)은 앱 실행이고, 배포된 에이전트의 스케줄러 · 들어오는 웹훅이 실행한 것은
 * 갈 자리가 없어 버린다(그 일은 프로젝트의 트리거가 맡고 그 실행은 `project_trigger_run` 에 남는다). DB 의 마이그레이션 20261119006000 과 같은 규칙이다.
 */
export const storedRun = (row: StoredRun): DeploymentRun | undefined =>
{
    const { trigger, scheduledAt: _scheduledAt, ...rest } = row;

    if (trigger === "manual" || trigger === "app")
    {
        return { ...rest, trigger };
    }

    return trigger === "webhook" && rest.source !== undefined ? { ...rest, trigger: "app" } : undefined;
};

export type RunOutcome = { readonly sessionId: string } | { readonly error: RunError };

export type StatusAction = "pause" | "unpause" | "archive";

export interface StatusChange
{
    readonly status: DeploymentStatus;
    /** `null` 이면 이유를 삭제한다 */
    readonly pausedReason: PausedReason | null;
}

/** 상태를 바꾼 결과. 보관한 배포된 에이전트는 바꾸지 못해 `undefined` 다 */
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

/** 웹훅으로 깬 세션에 보낼 말. 본문의 `message` 가 먼저이고, 없으면 배포된 에이전트의 초기 메시지다. 둘 다 없으면 `undefined` */
export const hookMessage = (initialMessage: string | undefined, payload: unknown): string | undefined =>
{
    if (typeof payload === "object" && payload !== null && "message" in payload && typeof payload.message === "string" && payload.message.trim() !== "")
    {
        return payload.message.trim();
    }

    const fallback = initialMessage?.trim() ?? "";

    return fallback === "" ? undefined : fallback;
};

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

/** 실행 이벤트를 밖으로 알리는지. Managed Agents 는 예약 실행만 알리고 수동 실행은 알리지 않는다. 앱이 실행한 실행은 알린다 */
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
