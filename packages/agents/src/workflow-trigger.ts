import type { Json } from "@os-playground/workflows";

import { latestRunIn, parseCron, validTimezone } from "./cron";
import type { ScheduledWorkflow } from "./workflow-record";

/**
 * 워크플로의 일정 · 웹훅 트리거의 규칙(2026-11-27). 시계와 웹훅 창구가 실행을 열 때 이 함수들로 정한다.
 *
 * - 일정은 켜진 워크플로의 지금 버전에만 걸린다(`listScheduledWorkflows`). 올리거나 다시 켠 때(`updatedAt`)보다 앞선 시각은 짚지 않는다.
 * - 지난 시각을 몰아서 실행하지 않는다. 프로젝트의 트리거와 같이 유예 안의 마지막 시각 하나만 짚는다.
 * - 같은 시각 · 같은 웹훅은 실행의 트리거 번호(`runKey`)가 한 번만 열리게 지킨다.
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

/** 트리거가 연 실행의 입력. 무엇이 열었는지를 `trigger` 로 싣는다 */
export const workflowTriggerInput = (source: { readonly scheduledAt: Date } | { readonly body: string }): Json =>
    "scheduledAt" in source
        ? { trigger: "schedule", scheduledAt: source.scheduledAt.toISOString() }
        : { trigger: "webhook", body: readBody(source.body) };
