import { latestRunIn, parseCron, validTimezone } from "./cron";
import type { TriggerTemplate } from "./definition";

/**
 * 프로젝트의 트리거(2026-11-18, 옮기는 차례 4, `docs/decisions/2026-11-17-하모니가-프로젝트를-돌리고-대화의-주체는-사람-한-명이다.md` 4번).
 * 웹훅 주소와 일정은 배포가 아니라 프로젝트가 갖고, 줄마다 어느 에이전트(배포)를 무슨 말로 실행할지가 붙는다.
 *
 * - 에이전트를 프로젝트에 더하면 그 정의의 트리거 본이 한 줄씩 복사된다(`triggersFromTemplates`, `fromTemplate`).
 *   그 뒤로는 프로젝트가 켜고 끄고 고친다. 정의의 본이 바뀌어도 이미 복사된 줄은 그대로다(사람의 결정).
 * - 에이전트를 빼면 그 에이전트의 줄도 빠진다(DB 가 함께 지운다).
 * - 실행한 세션은 그 프로젝트의 스레드 세션이다. 뿌리 메시지는 그 에이전트가 쓴 말의 첫 줄이고(`triggerTitle`), 「세션」 탭에 선다.
 *
 * ⚠ 실행할 때마다 실행 한 줄을 먼저 잡는다. 같은 줄의 같은 번호(`runKey`)는 DB 가 한 번만 받아 실행하는 쪽이 둘이어도 세션은 하나다.
 * ⚠ 지난 일정을 몰아서 실행하지 않는다. 배포의 일정과 같이 유예 안의 마지막 시각 하나만 실행된다(`triggerDueAt`).
 */

/**
 * 트리거의 종류.
 *
 * ⚠ DB 의 짝: `supabase/migrations/20261118001000_project_trigger.sql` 의 `project_trigger.kind` 검사(`schedule` · `webhook`).
 *    한쪽을 고치면 다른 쪽도 함께 고친다.
 */
export const PROJECT_TRIGGER_KINDS = ["schedule", "webhook"] as const;

export type ProjectTriggerKind = typeof PROJECT_TRIGGER_KINDS[number];

export interface ProjectTrigger
{
    readonly id: string;
    readonly tenantId: string;
    readonly projectId: string;
    /** 실행할 에이전트(배포). 그 프로젝트에 더한 에이전트다 */
    readonly instanceId: string;
    readonly kind: ProjectTriggerKind;
    /** 실행할 때 보낼 말 */
    readonly message: string;
    /** 일정이면 다섯 칸 cron 과 IANA 시간대 */
    readonly cron?: string;
    readonly timezone?: string;
    readonly enabled: boolean;
    /** 정의의 트리거 본에서 복사한 줄인가. 배포에서 옮긴 줄은 `false` 다 */
    readonly fromTemplate: boolean;
    readonly createdAt: string;
    /** 마지막으로 켜고 끄거나 고친 때. 일정은 그다음 시각부터 실행된다 */
    readonly updatedAt: string;
}

export type NewProjectTrigger = Omit<ProjectTrigger, "tenantId" | "updatedAt">;

export interface ProjectTriggerPatch
{
    readonly enabled?: boolean;
    readonly message?: string;
    readonly cron?: string;
    readonly timezone?: string;
}

/** 에이전트를 프로젝트에 더할 때 그 정의의 트리거 본을 줄로 옮긴다. 본 하나가 한 줄이고 켜진 채로 선다 */
export const triggersFromTemplates = (
    templates: ReadonlyArray<TriggerTemplate>,
    seat: { readonly projectId: string; readonly instanceId: string },
    make: { readonly id: () => string; readonly now: string },
): ReadonlyArray<NewProjectTrigger> =>
    templates.map((template) => ({
        id: make.id(),
        projectId: seat.projectId,
        instanceId: seat.instanceId,
        kind: template.kind,
        message: template.message.trim(),
        ...(template.kind === "schedule" ? { cron: template.cron.trim(), timezone: template.timezone.trim() } : {}),
        enabled: true,
        fromTemplate: true,
        createdAt: make.now,
    }));

/**
 * 지금 실행될 일정 시각. 켜진 일정 줄만이고, `(앞 끝, now]` 안의 마지막 시각이다. 앞 끝은 만든 때 · 고친 때 · `now - graceMs` 가운데 늦은 것이다.
 */
export const triggerDueAt = (trigger: Pick<ProjectTrigger, "kind" | "enabled" | "cron" | "timezone" | "createdAt" | "updatedAt">, now: Date, graceMs: number): Date | undefined =>
{
    if (trigger.kind !== "schedule" || !trigger.enabled || trigger.cron === undefined || trigger.timezone === undefined)
    {
        return undefined;
    }

    const from = Math.max(Date.parse(trigger.createdAt), Date.parse(trigger.updatedAt), now.getTime() - graceMs);

    return latestRunIn({ expression: trigger.cron, timezone: trigger.timezone }, new Date(from), now);
};

/** 실행 한 줄의 번호. 일정은 예약 시각, 웹훅은 보낸 쪽의 `webhook-id` 다. 같은 줄의 같은 번호는 한 번만 실행된다 */
export const runKey = (source: { readonly scheduledAt: Date } | { readonly webhookId: string }): string =>
    ("scheduledAt" in source ? `schedule/${source.scheduledAt.toISOString()}` : `webhook/${source.webhookId}`);

export type TriggerEditIssue = "empty_message" | "bad_cron" | "bad_timezone";

/** 고친 줄에서 고칠 곳. 말은 비우지 못하고, 일정은 cron 과 시간대를 읽을 수 있어야 한다 */
export const triggerEditIssue = (next: Pick<ProjectTrigger, "kind" | "message" | "cron" | "timezone">): TriggerEditIssue | undefined =>
{
    if (next.message.trim() === "")
    {
        return "empty_message";
    }

    if (next.kind !== "schedule")
    {
        return undefined;
    }

    if (parseCron(next.cron ?? "") === undefined)
    {
        return "bad_cron";
    }

    return validTimezone(next.timezone ?? "") ? undefined : "bad_timezone";
};

const TITLE_LIMIT = 80;

/** 트리거가 연 스레드의 뿌리 메시지. 말의 첫 줄이고 길면 줄인다 */
export const triggerTitle = (message: string): string =>
{
    const first = message.split("\n").map((line) => line.trim()).find((line) => line !== "") ?? "";
    const chars = [...first];

    return chars.length > TITLE_LIMIT ? `${chars.slice(0, TITLE_LIMIT - 1).join("")}…` : first;
};
