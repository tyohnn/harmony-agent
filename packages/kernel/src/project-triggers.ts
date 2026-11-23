import { randomUUID } from "node:crypto";

import { canEditPurpose, canSeeChannel, definitionParts, runKey, triggerDueAt, triggerEditIssue, triggersFromTemplates, type ProjectTrigger, type ProjectTriggerPatch, type TriggerEditIssue } from "@os-playground/agents";

import { rosterOf } from "./access";
import type { KernelConfig } from "./config";
import { newHookSecret, verifyHook, type HookHeaders } from "./hooks";
import { subscribeTrigger, unsubscribeTrigger, type TriggerSubscribeFailure } from "./trigger-app-events";
import { fire, type FireResult } from "./trigger-fire";
import { instanceWithDefinition } from "./instance-definition";

/**
 * 프로젝트의 트리거(2026-11-18, 옮기는 차례 4). 스케줄러 · 웹훅 · 앱 이벤트는 고용한 에이전트가 아니라 프로젝트가 갖고, 줄마다 어느 에이전트를 무슨 말로 실행할지가 붙는다
 * (도메인의 `project-trigger.ts`).
 *
 * - 에이전트를 프로젝트에 더하면 그 에이전트 정의의 트리거를 줄로 복사한다(`copyAgentTriggers`, `projects.ts` 의 `inviteToProject` 가 호출한다).
 * - 스케줄러(`tickProjectTriggers`)와 들어오는 웹훅(`receiveProjectHook`)은 실행 한 줄을 먼저 잡고, 그 에이전트가 쓴 뿌리 메시지 아래 스레드 세션을 연다.
 *   그 세션은 프로젝트의 스레드 세션이라 화면의 「세션」 탭에 선다.
 *
 * ⚠ **꺼 둔 줄은 실행하지 않는다.** 웹훅이면 서명을 확인한 뒤 `disabled` 로 답하고(창구는 409), 스케줄러는 시각이 와도 건너뛴다.
 * ⚠ **보관한 고용한 에이전트 · 보관한 에이전트의 줄은 실행하지 않는다**(`inactive`). 고용한 에이전트의 일시 중지는 이제 프로젝트의 줄을 막지 않는다. 켜고 끄는 것은 줄이다.
 * ⚠ 사람 없이 실행되는 길이라 세션은 연 사람 없이 선다. 프로젝트의 주인은 그 스레드를 「세션」 탭에서 본다.
 */
const GRACE_MS = 90_000;

/** 화면이 보는 줄. 에이전트의 이름을 함께 싣는다 */
export interface TriggerView extends ProjectTrigger
{
    readonly agentName: string;
}

const scopeOf = (projectId: string) => ({ kind: "project", projectId }) as const;

/** 그 프로젝트를 호출한 쪽이 보는지와 고칠 수 있는지 */
const access = async (projectId: string, config: KernelConfig): Promise<{ readonly visible: boolean; readonly editable: boolean }> =>
{
    const roster = await rosterOf(config);

    return { visible: canSeeChannel(config.principal, scopeOf(projectId), roster), editable: canEditPurpose(config.principal, scopeOf(projectId), roster) };
};

/** 그 고용한 에이전트가 고정한 에이전트 정의의 트리거와 게시본(조직 공유 · 마켓)으로 고용했는지. 없는 고용한 에이전트 · 에이전트 정의면 빈 목록이다 */
const templatesOf = async (instanceId: string, config: KernelConfig) =>
{
    const found = await instanceWithDefinition(instanceId, config);
    const listed = found !== undefined && (found.definition.listingId !== undefined || found.definition.marketListingId !== undefined);

    return { triggers: definitionParts(found?.definition.config ?? {}).triggers, origin: listed ? "listing" as const : "own" as const };
};

/**
 * 에이전트를 프로젝트에 더한 뒤 그 에이전트 정의의 트리거를 줄로 복사한다. 에이전트 정의의 트리거 하나가 켜진 줄 하나다. 더한 줄을 돌려준다.
 *
 * ⚠ 복사한 줄은 에이전트 정의와 끊어진다. 에이전트 정의의 본을 고쳐도 이미 복사된 줄은 그대로다(사람의 결정, 결정 노트 4번).
 * ⚠ 게시본(조직 공유 · 마켓)으로 고용한 에이전트의 줄은 모두 꺼진 채로 선다(2026-11-23 보안 리뷰, 도메인의 `triggersFromTemplates`). 받은 사람이 직접 켠다.
 */
export const copyAgentTriggers = async (projectId: string, instanceId: string, config: KernelConfig, now: Date = new Date()): Promise<ReadonlyArray<ProjectTrigger>> =>
{
    const { triggers, origin } = await templatesOf(instanceId, config);
    const rows = triggersFromTemplates(triggers, { projectId, instanceId }, { id: randomUUID, now: now.toISOString() }, origin);

    return rows.length === 0 ? [] : (await config.store.addProjectTriggers(config.tenantId, rows)) ?? [];
};

/** 프로젝트의 트리거와 호출한 사람이 고칠 수 있는지. 없거나 볼 수 없는 프로젝트면 `undefined` 다(부재) */
export const projectTriggers = async (projectId: string, config: KernelConfig): Promise<{ readonly triggers: ReadonlyArray<TriggerView>; readonly editable: boolean } | undefined> =>
{
    const { visible, editable } = await access(projectId, config);

    if (!visible || (await config.store.getProject(config.tenantId, projectId)) === undefined)
    {
        return undefined;
    }

    const [rows, instances] = await Promise.all([config.store.listProjectTriggers(config.tenantId, projectId), config.store.listAgentInstances(config.tenantId)]);
    const names = new Map(instances.map((instance) => [instance.id, instance.name]));

    return { triggers: rows.map((row) => ({ ...row, agentName: names.get(row.instanceId) ?? "" })), editable };
};

export type TriggerChange =
    | { readonly kind: "saved"; readonly trigger: ProjectTrigger }
    | { readonly kind: "missing" }
    | { readonly kind: "view-only" }
    | { readonly kind: "invalid"; readonly issue: TriggerEditIssue }
    /** 앱 이벤트 줄을 켜려 했지만 앱이 구독을 받지 않았다. 줄은 꺼진 채다 */
    | { readonly kind: "unsubscribed"; readonly reason: TriggerSubscribeFailure };

/** 그 프로젝트의 줄 하나. 호출한 쪽이 볼 수 없으면 `missing`, 고칠 수 없으면 `view-only` 다 */
const editableTrigger = async (projectId: string, triggerId: string, config: KernelConfig): Promise<ProjectTrigger | "missing" | "view-only"> =>
{
    const { visible, editable } = await access(projectId, config);
    const trigger = visible ? await config.store.getProjectTrigger(config.tenantId, triggerId) : undefined;

    if (trigger === undefined || trigger.projectId !== projectId)
    {
        return "missing";
    }

    return editable ? trigger : "view-only";
};

/**
 * 줄을 켜고 끄거나 말 · 스케줄을 고친다. 프로젝트의 목적을 고칠 수 있는 사람이 고친다. 말을 비우거나 읽지 못하는 스케줄이면 `invalid` 다.
 *
 * ⚠ **앱 이벤트 줄은 켜면 앱에 구독을 신청하고 끄면 뗀다**(`trigger-app-events.ts`). 신청이 실패하면 켜지 않고 이유를 돌려준다(`unsubscribed`).
 *    끄기는 앱에 닿지 않아도 끈다. 콜백이 꺼진 줄의 이벤트를 받지 않는다.
 */
export const changeProjectTrigger = async (projectId: string, triggerId: string, patch: ProjectTriggerPatch, config: KernelConfig, now: Date = new Date()): Promise<TriggerChange> =>
{
    const trigger = await editableTrigger(projectId, triggerId, config);

    if (trigger === "missing" || trigger === "view-only")
    {
        return { kind: trigger };
    }

    const trimmed: ProjectTriggerPatch = {
        ...(patch.enabled === undefined ? {} : { enabled: patch.enabled }),
        ...(patch.message === undefined ? {} : { message: patch.message.trim() }),
        ...(patch.cron === undefined || trigger.kind !== "schedule" ? {} : { cron: patch.cron.trim() }),
        ...(patch.timezone === undefined || trigger.kind !== "schedule" ? {} : { timezone: patch.timezone.trim() }),
    };
    const issue = triggerEditIssue({ ...trigger, ...trimmed });

    if (issue !== undefined)
    {
        return { kind: "invalid", issue };
    }

    if (trigger.kind === "app_event" && trimmed.enabled === true && trigger.subscription !== "active")
    {
        const subscribed = await subscribeTrigger(trigger, config);

        if (!subscribed.ok)
        {
            return { kind: "unsubscribed", reason: subscribed.reason };
        }
    }

    if (trigger.kind === "app_event" && trimmed.enabled === false)
    {
        await unsubscribeTrigger(trigger, config);
    }

    const saved = await config.store.updateProjectTrigger(config.tenantId, triggerId, trimmed, now.toISOString());

    return saved === undefined ? { kind: "missing" } : { kind: "saved", trigger: saved };
};

/**
 * 웹훅 줄의 서명 비밀. 없으면 만들고, `rotate` 면 새로 만들어 앞의 것을 덮는다. 고칠 수 있는 사람만 읽는다.
 *
 * ⚠ 비밀은 줄의 칸에 싣지 않는다. 사람이 「비밀 보기」를 누를 때만 이 함수로 읽는다.
 */
export const projectTriggerSecret = async (projectId: string, triggerId: string, options: { readonly rotate: boolean }, config: KernelConfig): Promise<{ readonly secret: string } | "missing" | "view-only"> =>
{
    const trigger = await editableTrigger(projectId, triggerId, config);

    if (trigger === "missing" || trigger === "view-only")
    {
        return trigger;
    }

    if (trigger.kind !== "webhook")
    {
        return "missing";
    }

    const existing = options.rotate ? undefined : await config.store.getProjectTriggerSecret(config.tenantId, triggerId);

    if (existing !== undefined)
    {
        return { secret: existing };
    }

    const secret = newHookSecret();

    return (await config.store.setProjectTriggerSecret(config.tenantId, triggerId, secret)) ? { secret } : "missing";
};

export type ProjectHookResult = { readonly kind: "rejected" } | FireResult;

/**
 * 프로젝트의 웹훅 줄로 들어온 요청. Standard Webhooks 서명을 그 줄의 비밀로 확인한 뒤 줄의 에이전트를 줄의 말로 실행한다.
 *
 * ⚠ 없는 줄 · 비밀을 만들지 않은 줄 · 스케줄러 줄 · 틀린 서명은 모두 같은 거절(`rejected`)이다. 어느 줄이 있는지 밖에서 알 수 없게 한다.
 * ⚠ 같은 `webhook-id` 로 다시 온 요청은 `duplicate` 다. 보낸 쪽이 다시 보내지 않게 창구는 성공으로 답한다.
 */
export const receiveProjectHook = async (triggerId: string, request: { readonly headers: HookHeaders; readonly body: string }, config: KernelConfig, now: Date = new Date()): Promise<ProjectHookResult> =>
{
    const trigger = await config.store.getProjectTrigger(config.tenantId, triggerId);
    const secret = trigger?.kind === "webhook" ? await config.store.getProjectTriggerSecret(config.tenantId, triggerId) : undefined;

    if (trigger === undefined || secret === undefined || verifyHook(secret, request.headers, request.body, now) !== "ok")
    {
        return { kind: "rejected" };
    }

    return fire(trigger, runKey({ webhookId: request.headers.id ?? "" }), { body: request.body, attachment: "webhook" }, config, now);
};

/**
 * 일정이 실행한다. 이 조직의 켜진 스케줄러 줄 가운데 지금 실행될 시각이 있는 것마다 실행한다. 이번에 연 스레드를 돌려준다.
 *
 * ⚠ 실행하는 쪽이 늦어도 유예(90초) 안의 마지막 시각 하나만 실행된다. 지난 시각은 몰아서 실행하지 않는다.
 */
export const tickProjectTriggers = async (config: KernelConfig, now: Date = new Date(), graceMs: number = GRACE_MS): Promise<ReadonlyArray<{ readonly triggerId: string; readonly sessionId: string }>> =>
{
    const fired: Array<{ readonly triggerId: string; readonly sessionId: string }> = [];

    for (const trigger of await config.store.listProjectTriggers(config.tenantId))
    {
        const due = triggerDueAt(trigger, now, graceMs);
        const result = due === undefined ? undefined : await fire(trigger, runKey({ scheduledAt: due }), undefined, config, now);

        if (result?.kind === "ran")
        {
            fired.push({ triggerId: trigger.id, sessionId: result.sessionId });
        }
    }

    return fired;
};
