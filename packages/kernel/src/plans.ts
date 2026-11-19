import { canEditPurpose, canSeeChannel, nextOrdinal, PLAN_LIMIT, planTitle, type Actor, type ChannelScope, type PlanItem, type PlanStatus } from "@os-playground/agents";

import { rosterOf } from "./access";
import type { KernelConfig } from "./config";
import { channelRefusal } from "./project-control";

/**
 * 채널의 계획(2026-11-06, 사람의 결정). 팀 채널 · 프로젝트 채널마다 작업 목록 하나이고, DB 의 `plan_item` 이 정본이다. 규칙은 도메인의 `plan.ts` 다.
 *
 * - 코디네이터는 시스템 도구(`system-tools/plan.ts`)로 더하고 고치고 삭제한다. 스레드의 에이전트와 다른 구성원은 읽는다.
 * - 사람은 창의 「계획」 탭에서 본다. 그 채널에 쓸 수 있는 사람(목적을 고칠 수 있는 사람과 같다)은 더하고 고치고 삭제한다.
 * - 스레드가 끝나면(에이전트의 `thread.done` · 사람의 「완료」) 그 스레드와 짝지은 작업이 끝남이 된다(`completeThreadPlan`).
 */
export type PlanChange =
    | { readonly kind: "add"; readonly title: string }
    | { readonly kind: "update"; readonly id: string; readonly title?: string; readonly status?: PlanStatus }
    | { readonly kind: "remove"; readonly id: string };

export type PlanChangeResult =
    | { readonly kind: "saved"; readonly items: ReadonlyArray<PlanItem> }
    | { readonly kind: "missing" }
    | { readonly kind: "not-member" }
    /** 다른 사람이 만든 프로젝트의 채널이다. 프로젝트는 만든 사람만 고친다(2026-11-18) */
    | { readonly kind: "view-only" }
    | { readonly kind: "bad-title" }
    | { readonly kind: "full"; readonly limit: number };

/** 화면이 볼 계획과 호출한 사람이 고칠 수 있는지. 없거나 볼 수 없는 채널이면 `undefined` 다(부재) */
export const channelPlan = async (scope: ChannelScope, config: KernelConfig): Promise<{ readonly items: ReadonlyArray<PlanItem>; readonly editable: boolean } | undefined> =>
{
    const roster = await rosterOf(config);

    if (!canSeeChannel(config.principal, scope, roster))
    {
        return undefined;
    }

    return { items: await config.store.listPlanItems(config.tenantId, scope), editable: canEditPurpose(config.principal, scope, roster) };
};

const actorOf = (config: KernelConfig): Actor | undefined => (config.principal.kind === "person" ? { type: "user", userId: config.principal.userId } : undefined);

/** 사람이 계획을 고친다. 볼 수 없는 채널 · 그 채널의 작업이 아니면 `missing`, 쓸 수 없는 사람은 `not-member`(다른 사람이 만든 프로젝트면 `view-only`)다 */
export const changePlan = async (scope: ChannelScope, change: PlanChange, config: KernelConfig, now: Date = new Date()): Promise<PlanChangeResult> =>
{
    const roster = await rosterOf(config);
    const by = actorOf(config);

    if (!canSeeChannel(config.principal, scope, roster))
    {
        return { kind: "missing" };
    }

    if (by === undefined || !canEditPurpose(config.principal, scope, roster))
    {
        return { kind: channelRefusal(scope) };
    }

    const items = await config.store.listPlanItems(config.tenantId, scope);
    const saved = async (done: boolean): Promise<PlanChangeResult> => (done ? { kind: "saved", items: await config.store.listPlanItems(config.tenantId, scope) } : { kind: "missing" });

    switch (change.kind)
    {
        case "add":
        {
            const title = planTitle(change.title);

            if (title === undefined)
            {
                return { kind: "bad-title" };
            }

            if (items.length >= PLAN_LIMIT)
            {
                return { kind: "full", limit: PLAN_LIMIT };
            }

            return saved(await config.store.addPlanItem(config.tenantId, { id: crypto.randomUUID(), channel: scope, title, status: "pending", ordinal: nextOrdinal(items), updatedBy: by, createdAt: now.toISOString() }) !== undefined);
        }
        case "update":
        {
            const title = change.title === undefined ? undefined : planTitle(change.title);

            if (change.title !== undefined && title === undefined)
            {
                return { kind: "bad-title" };
            }

            if (!items.some((item) => item.id === change.id))
            {
                return { kind: "missing" };
            }

            return saved(await config.store.updatePlanItem(config.tenantId, change.id, {
                ...(title === undefined ? {} : { title }),
                ...(change.status === undefined ? {} : { status: change.status }),
                updatedBy: by,
                now: now.toISOString(),
            }) !== undefined);
        }
        case "remove":
            return saved(items.some((item) => item.id === change.id) && await config.store.removePlanItem(config.tenantId, change.id));
    }
};

/** 끝난 스레드와 짝지은 작업을 끝남으로 바꾼다. 바꾼 작업을 돌려준다 */
export const completeThreadPlan = async (threadId: string, by: Actor, config: KernelConfig, now: Date = new Date()): Promise<ReadonlyArray<PlanItem>> =>
{
    const open = (await config.store.planItemsOfThread(config.tenantId, threadId)).filter((item) => item.status !== "completed");
    const done = await Promise.all(open.map((item) => config.store.updatePlanItem(config.tenantId, item.id, { status: "completed", activeForm: null, updatedBy: by, now: now.toISOString() })));

    return done.flatMap((item) => (item === undefined ? [] : [item]));
};
