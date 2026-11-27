import { randomUUID } from "node:crypto";

import { challengeReply, chooseEvents, hasPermission, readIncoming, subscribeParams, unsubscribeParams, type SubscribeFailure } from "@os-playground/apps";
import { NOBODY, runKey, systemPrincipal, workflowSubscriptionPlan, workflowTriggerInput, type AppEventTarget, type Workflow, type WorkflowAppSubscription } from "@os-playground/agents";

import { failureOf, listAll, withEvents } from "../app-events-client";
import { withGrants } from "../app-consent";
import { getApp } from "../apps";
import type { KernelConfig } from "../config";
import { loggedAs } from "../failure";
import { publicUrl } from "../grants";
import { newHookSecret, verifyHook, type HookHeaders } from "../hooks";
import { withDeploymentCredentials } from "../session-spec";

import { startTriggered, type TriggeredStart } from "./trigger-start";

/**
 * 워크플로의 앱 이벤트 트리거(2026-11-27). 코드의 `appEvent(app, event)` 마다 앱에 MCP Events 구독을 신청하고, 앱이 서명해 보낸 이벤트가 실행을 연다.
 *
 * - 올리거나 켜고 끌 때 구독을 맞춘다(`syncWorkflowAppEvents`, 계획은 도메인의 `workflowSubscriptionPlan`). 켜진 지금 버전의 이름만 남기고 나머지는 앱에서 뗀다.
 * - 이벤트(`receiveWorkflowAppEvent`)는 그 구독의 비밀로 서명을 확인하고, 앱이 보낸 `data` 를 입력으로 실행을 연다. 같은 `webhook-id` 는 한 번만 연다.
 *
 * ⚠ **앱은 구독을 받기 전에 콜백으로 확인 요청을 보낸다.** 그래서 비밀과 `pending` 줄을 먼저 두고 `events/subscribe` 를 보낸다. 받아 주면 `active`, 아니면 줄을 지운다.
 * ⚠ 앱은 프로젝트를 만든 사람(실행 주체)이 추가했고 `agent.wake` 권한을 동의했어야 한다. 앱 서버는 그 사람의 연결과 코디네이터가 도는 환경의 금고 줄로 부른다.
 *    도구 노드(`host.ts`)와 같은 자격이다.
 * ⚠ 없는 구독 · 다른 워크플로의 구독 · 틀린 서명은 모두 같은 거절(`rejected`)이다. 앱을 지웠거나 `agent.wake` 를 거두었으면 `gone`(창구는 410)이라 앱이 더 보내지 않는다.
 * ⚠ 꺼진 워크플로는 서명을 확인한 뒤에만 `disabled` 로 답한다. 도는 실행이 상한이면 `busy` 다(`trigger-start.ts`).
 */
export type WorkflowSubscribeFailure = "missing-app" | "permission" | "unreachable" | SubscribeFailure;

/** 올리거나 켤 때 신청하지 못한 구독. 실행은 열리지 않고, 고친 뒤 다시 올리거나 켜면 다시 신청한다 */
export interface UnsubscribedEvent extends AppEventTarget
{
    readonly reason: WorkflowSubscribeFailure;
}

/** 구독 하나의 콜백 주소. 창의 라우트 `POST /api/workflows/[id]/app-events/[subscriptionId]` 와 같아야 한다 */
export const workflowEventCallbackUrl = (subscription: Pick<WorkflowAppSubscription, "id" | "workflowId">): string =>
    `${publicUrl()}/api/workflows/${encodeURIComponent(subscription.workflowId)}/app-events/${encodeURIComponent(subscription.id)}`;

/** 프로젝트를 만든 사람을 실행 주체로, 코디네이터가 도는 환경의 금고 줄을 실은 설정. 프로젝트가 없으면 아무도 아니라 앱을 찾지 못한다 */
const makerConfig = async (workflow: Workflow, config: KernelConfig): Promise<KernelConfig> =>
{
    const project = await config.store.getProject(config.tenantId, workflow.projectId);

    if (project === undefined)
    {
        return { ...config, runner: NOBODY };
    }

    return { ...await withDeploymentCredentials(project.coordinator.instanceId, config), principal: systemPrincipal("workflow"), runner: { kind: "person", userId: project.createdBy } };
};

/** 이벤트로 실행을 열 수 있는 앱. 실행 주체가 추가하지 않았거나 `agent.wake` 를 주지 않았으면 그 이유다 */
const wakerOf = async (appId: string, config: KernelConfig) =>
{
    const app = await getApp(appId, config);

    if (app === undefined)
    {
        return "missing-app" as const;
    }

    return hasPermission(await withGrants(app, config), "agent.wake") ? app : "permission" as const;
};

/** 앱에서 구독을 뗀다. 앱이 없거나 닿지 않아도 줄은 지운다 */
const unsubscribe = async (subscription: WorkflowAppSubscription, config: KernelConfig): Promise<void> =>
{
    const app = await getApp(subscription.appId, config);

    if (app !== undefined)
    {
        await withEvents(app, config, async (events) =>
        {
            await events.request("events/unsubscribe", unsubscribeParams(subscription.event, workflowEventCallbackUrl(subscription)));
        }).catch(loggedAs(`워크플로의 앱 이벤트 구독을 떼지 못했어요(${subscription.id})`, undefined));
    }

    await config.store.dropWorkflowAppSubscription(config.tenantId, subscription.id);
};

/** 앱에 구독을 신청한다. 줄은 먼저 `pending` 으로 두고, 받아 주면 `active`, 아니면 지운다 */
const subscribe = async (workflow: Workflow, target: AppEventTarget, config: KernelConfig, now: Date): Promise<WorkflowSubscribeFailure | undefined> =>
{
    const app = await wakerOf(target.app, config);

    if (typeof app === "string")
    {
        return app;
    }

    const opened = await config.store.openWorkflowAppSubscription(config.tenantId, {
        id: randomUUID(),
        workflowId: workflow.id,
        appId: target.app,
        event: target.event,
        secret: newHookSecret(),
        now: now.toISOString(),
    });

    if (opened === undefined)
    {
        return "missing-app";
    }

    const sent = await withEvents(app, config, async (events): Promise<WorkflowSubscribeFailure | undefined> =>
    {
        if (!events.capable)
        {
            return "unsupported";
        }

        if (!chooseEvents([target.event], await listAll(events)).ok)
        {
            return "unknown-event";
        }

        await events.request("events/subscribe", subscribeParams(target.event, workflowEventCallbackUrl(opened.subscription), opened.secret));

        return undefined;
    }).catch((error: unknown) => failureOf(error));

    if (sent !== undefined)
    {
        await config.store.dropWorkflowAppSubscription(config.tenantId, opened.subscription.id);

        return sent;
    }

    if (await config.store.activateWorkflowAppSubscription(config.tenantId, opened.subscription.id, now.toISOString()) !== undefined)
    {
        return undefined;
    }

    // 앱은 받아 줬는데 그 사이 줄이 사라졌다(워크플로를 지웠다). 앱에 구독이 남아 콜백이 거절만 받지 않게 앱에서도 뗀다
    await unsubscribe(opened.subscription, config);

    return "missing-app";
};

/**
 * 워크플로의 앱 이벤트 구독을 지금 버전과 켜짐에 맞춘다. 신청하지 못한 구독을 이유와 함께 돌려준다.
 *
 * ⚠ 올리기와 켜고 끄기(`projects.ts`)가 부른다. 앱에 닿지 못해도 버전과 켜짐은 그대로이고, 신청하지 못한 이름은 실행을 열지 않는다.
 */
export const syncWorkflowAppEvents = async (workflowId: string, config: KernelConfig, now: Date = new Date()): Promise<ReadonlyArray<UnsubscribedEvent>> =>
{
    const workflow = await config.store.getWorkflow(config.tenantId, workflowId);

    if (workflow === undefined)
    {
        return [];
    }

    const version = await config.store.getWorkflowVersion(config.tenantId, workflow.id, workflow.version);
    const existing = await config.store.listWorkflowAppSubscriptions(config.tenantId, workflow.id);
    const plan = workflowSubscriptionPlan({ enabled: workflow.enabled, triggers: version?.triggers ?? [] }, existing);

    if (plan.open.length === 0 && plan.drop.length === 0)
    {
        return [];
    }

    const asMaker = await makerConfig(workflow, config);
    const failed: Array<UnsubscribedEvent> = [];

    for (const subscription of plan.drop)
    {
        await unsubscribe(subscription, asMaker);
    }

    for (const target of plan.open)
    {
        const reason = await subscribe(workflow, target, asMaker, now);

        if (reason !== undefined)
        {
            failed.push({ ...target, reason });
        }
    }

    return failed;
};

export type WorkflowAppEventResult =
    | TriggeredStart
    | { readonly kind: "rejected" }
    | { readonly kind: "challenge"; readonly reply: { readonly challenge: string } }
    | { readonly kind: "malformed" }
    | { readonly kind: "ignored"; readonly reason: "control" | "not-subscribed" }
    | { readonly kind: "gone" };

/**
 * 구독 하나의 콜백. 그 구독의 비밀로 서명을 확인하고, 확인 요청에는 challenge 를 돌려주며, 이벤트는 앱이 보낸 `data` 로 실행을 연다.
 *
 * ⚠ 확인 요청은 신청하는 중(`pending`)에도 답한다. 초안의 제어 알림(`gap` · `terminated`)은 받기만 한다.
 * ⚠ 구독이 `active` 가 아니거나, 다른 이름이거나, 지금 버전에 그 `appEvent()` 가 없으면 받기만 한다(`not-subscribed`).
 */
export const receiveWorkflowAppEvent = async (
    workflowId: string,
    subscriptionId: string,
    request: { readonly headers: HookHeaders; readonly body: string },
    config: KernelConfig,
    now: Date = new Date(),
): Promise<WorkflowAppEventResult> =>
{
    const found = await config.store.getWorkflowAppSubscription(config.tenantId, subscriptionId);

    if (found === undefined || found.subscription.workflowId !== workflowId || verifyHook(found.secret, request.headers, request.body, now) !== "ok")
    {
        return { kind: "rejected" };
    }

    const incoming = readIncoming(request.body);

    switch (incoming.kind)
    {
        case "verification":
            return { kind: "challenge", reply: challengeReply(incoming.challenge) };
        case "control":
            return { kind: "ignored", reason: "control" };
        case "malformed":
            return { kind: "malformed" };
        case "event":
            break;
    }

    const { subscription } = found;
    const workflow = await config.store.getWorkflow(config.tenantId, workflowId);

    if (workflow === undefined || typeof (await wakerOf(subscription.appId, await makerConfig(workflow, config))) === "string")
    {
        return { kind: "gone" };
    }

    if (!workflow.enabled)
    {
        return { kind: "disabled" };
    }

    const version = await config.store.getWorkflowVersion(config.tenantId, workflow.id, workflow.version);
    const wanted = version?.triggers.some((trigger) => trigger.kind === "app_event" && trigger.app === subscription.appId && trigger.event === subscription.event) === true;

    if (subscription.status !== "active" || incoming.name !== subscription.event || !wanted)
    {
        return { kind: "ignored", reason: "not-subscribed" };
    }

    const input = workflowTriggerInput({ app: subscription.appId, event: subscription.event, body: request.body });

    return startTriggered(workflow, "app_event", input, runKey({ appEventId: request.headers.id ?? "" }), config, now);
};
