import { chooseEvents, challengeReply, hasPermission, readIncoming, subscribeParams, unsubscribeParams, type ListedEvent, type SubscribeFailure } from "@os-playground/apps";
import { NOBODY, runKey, type ProjectTrigger } from "@os-playground/agents";

import { appEvents, failureOf, listAll, withEvents } from "./app-events-client";
import { withGrants } from "./app-consent";
import { getApp } from "./apps";
import { type KernelConfig } from "./config";
import { loggedAs } from "./failure";
import { publicUrl } from "./grants";
import { newHookSecret, verifyHook, type HookHeaders } from "./hooks";
import { withDeploymentCredentials } from "./session-spec";
import { fire, type FireResult } from "./trigger-fire";

/**
 * 프로젝트의 앱 이벤트 트리거(2026-11-18). 앱의 MCP Events 구독은 배포된 에이전트가 아니라 프로젝트의 트리거 줄이 갖는다. 스케줄러 · 웹훅과 같은 길이다.
 *
 * - 줄을 켜면 앱에 구독을 신청한다(`subscribeTrigger`, `project-triggers.ts` 의 `changeProjectTrigger` 가 호출한다). 끄거나 에이전트를 프로젝트에서 빼면 뗀다
 *   (`unsubscribeTrigger`). 앱을 삭제하거나 배포된 에이전트를 보관하면 그 줄들을 떼고 끈다(`detachTriggerAppEvents`).
 * - 앱이 서명해 보낸 이벤트는 그 줄의 에이전트를 그 줄의 말로 실행한다(`receiveTriggerAppEvent`). 세션은 프로젝트의 스레드 세션이라 「세션」 탭에 선다.
 *
 * ⚠ **앱은 구독을 받기 전에 콜백으로 확인 요청을 보낸다.** 그래서 비밀과 `pending` 을 줄에 먼저 적고 `events/subscribe` 를 보낸다. 앱이 받아 주면 `active`,
 *    거절하면 구독을 지운다. 비밀은 그 줄의 것이고 웹훅 줄과 같이 줄의 칸에 싣지 않는다.
 * ⚠ 앱은 그 프로젝트를 만든 사람(실행 주체, 2026-11-18)이 추가했고 `agent.wake` 권한을 동의했어야 한다. 앱 서버는 그 줄의 배포된 에이전트의 컴퓨터가
 *    뜬 설정의 금고 줄과 만든 사람의 연결로 호출한다(`callConfig`).
 * ⚠ 콜백은 줄 기준이다(`/api/triggers/<줄>/app-events`). 없는 줄 · 앱 이벤트가 아닌 줄 · 틀린 서명은 모두 같은 거절(`rejected`)이고, 앱을 삭제했거나
 *    `agent.wake` 를 거두었으면 `gone`(창구는 410)이라 앱이 더 보내지 않는다. 같은 `webhook-id` 는 실행 한 줄이 한 번만 받는다.
 */
export type TriggerSubscribeFailure = "missing-app" | "permission" | "unreachable" | SubscribeFailure;

export type TriggerSubscribed = { readonly ok: true; readonly trigger: ProjectTrigger } | { readonly ok: false; readonly reason: TriggerSubscribeFailure };

/** 앱 이벤트 줄의 콜백 주소. 줄 번호로 늘 같은 자리가 서므로 저장하지 않는다 */
export const triggerCallbackUrl = (triggerId: string): string => `${publicUrl()}/api/triggers/${encodeURIComponent(triggerId)}/app-events`;

/**
 * 그 줄이 선 프로젝트를 만든 사람을 실행 주체로 실은 설정(2026-11-18, `runnerOf`). 프로젝트의 턴은 만든 사람이 추가한 앱 · 그 사람의 연결 · 동의로 돈다.
 * 프로젝트가 없으면 아무도 아니라 앱을 찾지 못한다.
 */
const asMaker = async (trigger: ProjectTrigger, config: KernelConfig): Promise<KernelConfig> =>
{
    const maker = (await config.store.getProject(config.tenantId, trigger.projectId))?.createdBy;

    return { ...config, runner: maker === undefined ? NOBODY : { kind: "person", userId: maker } };
};

/** 그 줄의 앱 서버를 부르는 설정. 배포된 에이전트의 컴퓨터가 뜬 설정의 금고 줄을 싣고, 실행 주체는 프로젝트를 만든 사람이다 */
const callConfig = async (trigger: ProjectTrigger, config: KernelConfig): Promise<KernelConfig> =>
    ({ ...await withDeploymentCredentials(trigger.instanceId, config), runner: (await asMaker(trigger, config)).runner ?? NOBODY });

/** 이벤트로 에이전트를 실행할 수 있는 앱. 설정의 실행 주체가 추가하지 않았거나 그 사람이 `agent.wake` 권한을 주지 않았으면 그 이유다 */
const wakerOf = async (appId: string | undefined, config: KernelConfig) =>
{
    const app = appId === undefined ? undefined : await getApp(appId, config);

    if (app === undefined)
    {
        return "missing-app" as const;
    }

    return hasPermission(await withGrants(app, config), "agent.wake") ? app : "permission" as const;
};

/** 그 줄의 앱. 프로젝트를 만든 사람이 추가한 앱이어야 한다 */
const appOf = async (trigger: ProjectTrigger, config: KernelConfig) => wakerOf(trigger.appId, await asMaker(trigger, config));

/** 고를 이벤트를 읽지 못한 이유. 에이전트 실행 권한이 없어도 목록은 읽으므로 `permission` 은 없다 */
export type TriggerEventChoiceFailure = Exclude<TriggerSubscribeFailure, "permission">;

export type TriggerEventChoices =
    | { readonly ok: true; readonly events: ReadonlyArray<ListedEvent>; readonly canWake: boolean }
    | { readonly ok: false; readonly reason: TriggerEventChoiceFailure };

/**
 * 에이전트 정의의 앱 이벤트 트리거가 고를 이벤트(2026-11-18). 호출한 사람이 추가한 앱의 `events/list` 를 끝까지 읽고, 웹훅으로 받는 이름만 설명과 함께 돌려준다.
 * 추가하지 않은 앱(`missing-app`) · 이벤트를 내지 않는 앱(`unsupported`) · 닿지 않는 앱(`unreachable`)은 이유다.
 *
 * ⚠ `agent.wake` 가 없는 앱도 목록은 읽어 돌려주고 `canWake: false` 로 알린다(사람의 결정). 에이전트 정의는 이름을 미리 적어 두고, 줄을 켤 때
 *   (`subscribeTrigger`) 권한이 없으면 그때 `permission` 으로 막힌다.
 * ⚠ 앱 서버는 호출한 사람의 설정으로 부른다. 줄을 켤 때처럼 배포된 에이전트의 자격이 아니다. 고르는 것은 사람이고 아직 줄이 없다.
 */
export const triggerEventChoices = async (appId: string, config: KernelConfig): Promise<TriggerEventChoices> =>
{
    const app = await getApp(appId, config);

    if (app === undefined)
    {
        return { ok: false, reason: "missing-app" };
    }

    const listed = await appEvents(app, config);

    if (!listed.ok)
    {
        return listed;
    }

    return { ok: true, events: listed.value, canWake: hasPermission(await withGrants(app, config), "agent.wake") };
};

/**
 * 앱 이벤트 줄의 구독을 앱에 신청한다. 앱이 받아 주면 `active` 로 적은 줄을, 아니면 이유를 돌려주고 구독을 지운다.
 *
 * ⚠ 이미 신청한 이름도 다시 보낸다. MCP Events 의 구독은 같은 이름 · 인자 · 콜백이면 하나라서 늘지 않는다.
 */
export const subscribeTrigger = async (trigger: ProjectTrigger, config: KernelConfig): Promise<TriggerSubscribed> =>
{
    const app = await appOf(trigger, config);

    if (typeof app === "string" || trigger.kind !== "app_event" || trigger.eventName === undefined)
    {
        return { ok: false, reason: typeof app === "string" ? app : "missing-app" };
    }

    const eventName = trigger.eventName;
    const secret = (await config.store.getProjectTriggerSecret(config.tenantId, trigger.id)) ?? newHookSecret();

    await config.store.setProjectTriggerSecret(config.tenantId, trigger.id, secret);
    await config.store.setTriggerSubscription(config.tenantId, trigger.id, "pending");

    const sent = await withEvents(app, await callConfig(trigger, config), async (events): Promise<TriggerSubscribeFailure | undefined> =>
    {
        if (!events.capable)
        {
            return "unsupported";
        }

        const choice = chooseEvents([eventName], await listAll(events));

        if (!choice.ok)
        {
            return "unknown-event";
        }

        await events.request("events/subscribe", subscribeParams(eventName, triggerCallbackUrl(trigger.id), secret));

        return undefined;
    }).catch((error: unknown) => failureOf(error));

    const saved = await config.store.setTriggerSubscription(config.tenantId, trigger.id, sent === undefined ? "active" : null);

    if (sent !== undefined || saved === undefined)
    {
        return { ok: false, reason: sent ?? "missing-app" };
    }

    return { ok: true, trigger: saved };
};

/**
 * 앱 이벤트 줄의 구독을 앱에서 뗀다. 앱이 없거나 닿지 않아도 줄의 구독은 지운다. 앱이 뗐다고 답했는지를 돌려준다.
 *
 * ⚠ 구독하지 않은 줄이면 앱을 호출하지 않는다.
 */
export const unsubscribeTrigger = async (trigger: ProjectTrigger, config: KernelConfig): Promise<boolean> =>
{
    if (trigger.kind !== "app_event" || trigger.subscription === undefined)
    {
        return true;
    }

    const app = trigger.appId === undefined ? undefined : await getApp(trigger.appId, await asMaker(trigger, config));
    const eventName = trigger.eventName ?? "";
    const acknowledged = app === undefined
        ? false
        : await withEvents(app, await callConfig(trigger, config), async (events) =>
        {
            await events.request("events/unsubscribe", unsubscribeParams(eventName, triggerCallbackUrl(trigger.id)));

            return true;
        }).catch(loggedAs(`앱 이벤트 트리거의 구독을 떼지 못했어요(${trigger.id})`, false));

    await config.store.setTriggerSubscription(config.tenantId, trigger.id, null);

    return acknowledged;
};

/**
 * 앱을 삭제하거나 배포된 에이전트를 보관할 때 그 앱 · 그 에이전트의 앱 이벤트 줄을 모두 앱에서 떼고 끈다. 뗀 줄의 수를 돌려준다.
 *
 * ⚠ 줄은 지우지 않는다. 프로젝트 설정에서 그 줄이 꺼진 채로 보이고, 같은 앱을 다시 설치하면 사람이 다시 켠다.
 */
export const detachTriggerAppEvents = async (
    filter: { readonly appId: string; readonly createdBy?: string } | { readonly instanceId: string },
    config: KernelConfig,
    now: Date = new Date(),
): Promise<number> =>
{
    // ⚠ `createdBy` 를 주면 그 사람이 만든 프로젝트의 줄만 뗀다. 앱은 사람마다 추가하므로(2026-11-18) 한 사람이 앱을 빼면 그 사람의 프로젝트 트리거만 멈춘다
    const maker = "createdBy" in filter ? filter.createdBy : undefined;
    const mine = maker === undefined
        ? undefined
        : new Set((await config.store.listProjects(config.tenantId)).filter((project) => project.createdBy === maker).map((project) => project.id));
    const rows = (await config.store.listProjectTriggers(config.tenantId))
        .filter((row) => row.kind === "app_event" && ("appId" in filter ? row.appId === filter.appId : row.instanceId === filter.instanceId))
        .filter((row) => mine === undefined || mine.has(row.projectId))
        .filter((row) => row.enabled || row.subscription !== undefined);

    for (const row of rows)
    {
        await unsubscribeTrigger(row, config);
        await config.store.updateProjectTrigger(config.tenantId, row.id, { enabled: false }, now.toISOString());
    }

    return rows.length;
};

/** 에이전트를 프로젝트에서 빼기 전에 그 에이전트의 앱 이벤트 줄을 앱에서 뗀다. 줄은 DB 가 함께 지운다 */
export const releaseAgentTriggers = async (projectId: string, instanceId: string, config: KernelConfig): Promise<void> =>
{
    const rows = (await config.store.listProjectTriggers(config.tenantId, projectId)).filter((row) => row.instanceId === instanceId && row.kind === "app_event");

    for (const row of rows)
    {
        await unsubscribeTrigger(row, config);
    }
};

export type TriggerAppEventResult =
    | { readonly kind: "rejected" }
    | { readonly kind: "challenge"; readonly reply: { readonly challenge: string } }
    | { readonly kind: "malformed" }
    | { readonly kind: "ignored"; readonly reason: "control" | "not-subscribed" }
    | { readonly kind: "gone" }
    | FireResult;

/**
 * 앱 이벤트 줄의 콜백. 그 줄의 비밀로 서명을 확인하고, 확인 요청에는 challenge 를 돌려주며, 이벤트는 그 줄의 에이전트를 그 줄의 말로 실행한다.
 * 이벤트의 data 는 말에 넣지 않고 `app-event.json` 으로 붙인다.
 *
 * ⚠ 확인 요청은 구독을 신청하는 중(`pending`)에도 답한다. 초안의 제어 알림(`gap` · `terminated`)은 받기만 한다.
 * ⚠ 꺼 둔 줄은 `disabled`(창구는 409), 구독이 `active` 가 아니거나 줄의 이벤트가 아닌 이름은 받기만 한다(`not-subscribed`).
 */
export const receiveTriggerAppEvent = async (triggerId: string, request: { readonly headers: HookHeaders; readonly body: string }, config: KernelConfig, now: Date = new Date()): Promise<TriggerAppEventResult> =>
{
    const trigger = await config.store.getProjectTrigger(config.tenantId, triggerId);
    const secret = trigger?.kind === "app_event" ? await config.store.getProjectTriggerSecret(config.tenantId, triggerId) : undefined;

    if (trigger === undefined || secret === undefined || verifyHook(secret, request.headers, request.body, now) !== "ok")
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

    if (typeof (await appOf(trigger, config)) === "string")
    {
        return { kind: "gone" };
    }

    if (!trigger.enabled)
    {
        return { kind: "disabled" };
    }

    if (trigger.subscription !== "active" || trigger.eventName !== incoming.name)
    {
        return { kind: "ignored", reason: "not-subscribed" };
    }

    return fire(trigger, runKey({ appEventId: request.headers.id ?? "" }), { body: request.body, attachment: "app-event" }, config, now);
};
