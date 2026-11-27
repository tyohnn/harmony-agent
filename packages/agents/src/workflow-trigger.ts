import type { Json } from "@os-playground/workflows";

import { latestRunIn, parseCron, validTimezone } from "./cron";
import type { ScheduledWorkflow, WorkflowAppSubscription, WorkflowVersion } from "./workflow-record";

/**
 * 워크플로의 일정 · 웹훅 트리거의 규칙(2026-11-27). 시계와 웹훅 창구가 실행을 열 때 이 함수들로 정한다.
 *
 * - 일정은 켜진 워크플로의 지금 버전에만 걸린다(`listScheduledWorkflows`). 올리거나 다시 켠 때(`updatedAt`)보다 앞선 시각은 짚지 않는다.
 * - 지난 시각을 몰아서 실행하지 않는다. 프로젝트의 트리거와 같이 유예 안의 마지막 시각 하나만 짚는다.
 * - 같은 시각 · 같은 웹훅은 실행의 트리거 번호(`runKey`)가 한 번만 열리게 지킨다.
 * - 앱 이벤트는 켜진 워크플로의 지금 버전의 `appEvent()` 마다 구독 하나다(`workflowSubscriptionPlan`). 지난 버전의 이름과 꺼진 워크플로의 구독은 뗀다.
 */
type ScheduleTrigger = ScheduledWorkflow["schedules"][number];

export type WorkflowScheduleIssue = "bad_cron" | "bad_timezone";

/** 올릴 때 일정에서 고칠 곳. 코드의 검사는 cron 의 모양만 보므로 값의 범위와 시간대는 여기서 본다 */
export const workflowScheduleIssue = (schedule: ScheduleTrigger): WorkflowScheduleIssue | undefined =>
{
    if (parseCron(schedule.cron) === undefined)
    {
        return "bad_cron";
    }

    return validTimezone(schedule.timeZone) ? undefined : "bad_timezone";
};

/** 지금 짚을 시각. 일정 가운데 유예 안에 온 가장 늦은 시각 하나이고, 없으면 `undefined` 다 */
export const workflowDueAt = (scheduled: ScheduledWorkflow, now: Date, graceMs: number): Date | undefined =>
{
    const from = new Date(Math.max(Date.parse(scheduled.workflow.updatedAt), now.getTime() - graceMs));
    const dues = scheduled.schedules
        .filter((schedule) => workflowScheduleIssue(schedule) === undefined)
        .flatMap((schedule) => latestRunIn({ expression: schedule.cron, timezone: schedule.timeZone }, from, now) ?? []);

    return dues.reduce<Date | undefined>((latest, at) => (latest === undefined || at.getTime() > latest.getTime() ? at : latest), undefined);
};

const readBody = (body: string): Json =>
{
    try
    {
        const parsed: Json = JSON.parse(body);

        return parsed;
    }
    catch
    {
        return body;
    }
};

/** 웹훅 본문이 실행에 넘기는 값. JSON 이면 읽은 값, 아니면 받은 글 그대로다. 신호의 값도 같다 */
export const hookBodyValue = readBody;

const eventData = (body: string): Json =>
{
    const parsed = readBody(body);

    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) && "data" in parsed ? parsed.data ?? null : null;
};

/** 트리거가 연 실행의 입력. 무엇이 열었는지를 `trigger` 로 싣는다. 앱 이벤트는 앱이 보낸 본문의 `data` 만 넘긴다(없으면 `null`) */
export const workflowTriggerInput = (source: { readonly scheduledAt: Date } | { readonly body: string } | { readonly app: string; readonly event: string; readonly body: string }): Json =>
{
    if ("scheduledAt" in source)
    {
        return { trigger: "schedule", scheduledAt: source.scheduledAt.toISOString() };
    }

    return "app" in source
        ? { trigger: "app_event", app: source.app, event: source.event, data: eventData(source.body) }
        : { trigger: "webhook", body: readBody(source.body) };
};

/** 앱에 신청할 이벤트 하나 */
export interface AppEventTarget
{
    readonly app: string;
    readonly event: string;
}

/** 앱 이벤트 구독을 맞추는 계획. 새로 신청할 것과 뗄 구독이다 */
export interface WorkflowSubscriptionPlan
{
    readonly open: ReadonlyArray<AppEventTarget>;
    readonly drop: ReadonlyArray<WorkflowAppSubscription>;
}

/**
 * 워크플로의 앱 이벤트 구독을 맞추는 계획. 켜진 워크플로면 지금 버전의 `appEvent()` 마다 구독이 하나 있어야 하고, 그 밖의 구독은 뗀다.
 * 꺼진 워크플로는 구독을 모두 뗀다. 같은 앱 · 이벤트를 두 번 적어도 구독은 하나다.
 *
 * ⚠ 이미 있는 구독도 `pending` 이면 다시 신청한다. 앱이 받아 주기 전에 멈췄을 수 있고, MCP Events 의 구독은 같은 이름 · 콜백이면 하나라 늘지 않는다.
 */
export const workflowSubscriptionPlan = (wanted: { readonly enabled: boolean; readonly triggers: WorkflowVersion["triggers"] }, existing: ReadonlyArray<WorkflowAppSubscription>): WorkflowSubscriptionPlan =>
{
    const keyOf = (target: AppEventTarget): string => `${target.app}\u0000${target.event}`;
    const targets = wanted.enabled ? wanted.triggers.flatMap((trigger) => (trigger.kind === "app_event" ? [{ app: trigger.app, event: trigger.event }] : [])) : [];
    const unique = [...new Map(targets.map((target) => [keyOf(target), target])).values()];
    const keep = new Set(unique.map(keyOf));
    const active = new Set(existing.filter((row) => row.status === "active").map((row) => keyOf({ app: row.appId, event: row.event })));

    return {
        open: unique.filter((target) => !active.has(keyOf(target))),
        drop: existing.filter((row) => !keep.has(keyOf({ app: row.appId, event: row.event }))),
    };
};
