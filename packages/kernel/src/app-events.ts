import { randomUUID } from "node:crypto";

import { ProtocolError } from "@modelcontextprotocol/client";
import {
    callbackPath,
    chooseEvents,
    hasEventsCapability,
    hasPermission,
    readEventList,
    subscribeFailureOf,
    subscribeParams,
    unsubscribeParams,
    type AppManifest,
    type AppSubscription,
    type ListedEvent,
    type SubscribeFailure,
} from "@os-playground/apps";

import { disconnectApp, forgetAppCredentials } from "./app-auth/connect";
import { forgetAppGrant, withGrants } from "./app-consent";
import { getApp, listApps, uninstallApp } from "./apps";
import { type KernelConfig } from "./config";
import { myInstallation } from "./installations";
import { publicUrl } from "./grants";
import { newHookSecret } from "./hooks";
import { anyResult, withAppClient } from "./mcp-client";
import { withDeploymentCredentials } from "./session-spec";
import { loggedAs } from "./failure";
import { isManagedDeployment } from "./managed";
import { controlsDeployment } from "./project-control";

/**
 * 설치한 앱의 MCP Events 를 구독하고 끊는다(8b). 이벤트를 받는 쪽은 `app-event-inbox.ts` 다.
 *
 * ⚠ **MCP TS SDK 에는 `events/*` 메서드가 없다.** 같은 streamable HTTP 클라이언트로 JSON-RPC 요청을 그대로 보내고, 답은 모양을 묻지 않는
 *    결과 프레임(`anyResult`)으로 받아 도메인(`readEventList`)이 읽는다. 2026-07-28 서버에는 SDK 가 요청마다 `_meta` 를 싣는다(`mcp-client.ts`).
 * ⚠ **SDK 는 능력을 읽을 때 모르는 칸을 버린다.** ChatGPT 방식의 `capabilities.events` 가 사라지므로, 옛 서버는 `initialize` 의 첫 답을,
 *    새 서버는 `server/discover` 의 답을 원래 모양 그대로 읽는다(`AppSession.capabilities`).
 * ⚠ **앱은 구독을 받기 전에 콜백으로 확인 요청을 보낸다.** 그래서 비밀을 실은 구독(`pending`)을 DB 에 먼저 적고 `events/subscribe` 를
 *    보낸다. 앱이 받아 주면 `active` 로 바꾸고, 거절하면 이번에 더한 이름을 끊고 새로 적은 구독은 삭제한다.
 * ⚠ 끊는 일은 앱에 닿지 않아도 DB 의 구독을 삭제한다. 콜백이 그 구독을 찾지 못하면 서명을 확인하지 못해 이벤트를 받지 않는다.
 */
const TIMEOUT_MS = 15_000;
const MAX_PAGES = 10;

export type AppEventsFailure = "missing-app" | "permission" | "missing-deployment" | "archived" | "managed" | "view-only" | "unreachable" | "empty" | SubscribeFailure;

export type AppEventsResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly reason: AppEventsFailure };

/** 화면에 보이는 구독. 비밀은 싣지 않는다 */
export interface AppSubscriptionView
{
    readonly id: string;
    readonly appId: string;
    readonly deploymentId: string;
    readonly eventNames: ReadonlyArray<string>;
    readonly status: AppSubscription["status"];
    readonly callbackUrl: string;
    readonly createdAt: string;
    readonly updatedAt: string;
}

export interface AppEventChoice
{
    readonly appId: string;
    readonly appName: string;
    /** 앱이 낸 이벤트. 앱이 이벤트를 내지 않거나 닿지 않거나 `agent.wake` 권한이 없으면 비어 있고 이유가 선다 */
    readonly events: ReadonlyArray<ListedEvent>;
    readonly unavailable?: "permission" | "unsupported" | "unreachable";
    readonly subscription?: AppSubscriptionView;
}

const fail = <T>(reason: AppEventsFailure): AppEventsResult<T> => ({ ok: false, reason });

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

export const callbackUrl = (appId: string, subscriptionId: string): string => `${publicUrl()}${callbackPath(appId, subscriptionId)}`;

const view = (subscription: AppSubscription): AppSubscriptionView => ({
    id: subscription.id,
    appId: subscription.appId,
    deploymentId: subscription.deploymentId,
    eventNames: subscription.eventNames,
    status: subscription.status,
    callbackUrl: callbackUrl(subscription.appId, subscription.id),
    createdAt: subscription.createdAt,
    updatedAt: subscription.updatedAt,
});

interface EventsClient
{
    readonly capable: boolean;
    readonly request: (method: string, params: Readonly<Record<string, unknown>>) => Promise<unknown>;
}

const withEvents = async <T>(app: AppManifest, config: KernelConfig, work: (events: EventsClient) => Promise<T>): Promise<T> =>
    withAppClient(app, config, async (session) => work({
        capable: hasEventsCapability(await session.capabilities()),
        request: async (method, params) => session.client.request({ method, params: { ...params } }, anyResult, { timeout: TIMEOUT_MS }),
    }), TIMEOUT_MS);

/** 앱 서버가 거절한 JSON-RPC 오류는 그 이유로, 닿지 않거나 늦거나 인증에서 막힌 것은 `unreachable` 로 옮긴다 */
const failureOf = (error: unknown): AppEventsFailure => (error instanceof ProtocolError ? subscribeFailureOf(error.code) : "unreachable");

/** `events/list` 를 끝까지 읽는다. 쪽수가 너무 많으면 앞의 열 쪽만 읽는다 */
const listAll = async (events: EventsClient): Promise<ReadonlyArray<ListedEvent>> =>
{
    const listed: Array<ListedEvent> = [];
    let cursor: string | undefined;

    for (let page = 0; page < MAX_PAGES; page += 1)
    {
        const result = await events.request("events/list", cursor === undefined ? {} : { cursor });

        listed.push(...readEventList(result));
        cursor = isRecord(result) && typeof result.nextCursor === "string" && result.nextCursor !== "" ? result.nextCursor : undefined;

        if (cursor === undefined)
        {
            break;
        }
    }

    return listed;
};

/** 앱 서버가 낸 이벤트. 이벤트를 내지 않는 서버는 `unsupported`, 닿지 않으면 `unreachable` 이다 */
export const appEvents = async (app: AppManifest, config: KernelConfig): Promise<AppEventsResult<ReadonlyArray<ListedEvent>>> =>
    withEvents(app, config, async (events): Promise<AppEventsResult<ReadonlyArray<ListedEvent>>> => (events.capable ? { ok: true, value: await listAll(events) } : fail("unsupported")))
        .catch((error: unknown) => fail(failureOf(error)));

const subscriptionOf = async (appId: string, deploymentId: string, config: KernelConfig): Promise<AppSubscription | undefined> =>
    (await config.store.listAppSubscriptions(config.tenantId, { appId, deploymentId }))[0];

/**
 * 배포 화면의 「앱 이벤트」. 설치한 앱마다 낸 이벤트와 이 배포의 구독을 돌려준다. 없는 배포면 `undefined` 다.
 *
 * ⚠ `agent.wake` 권한이 없는 앱은 앱 서버를 호출하지 않는다. 구독하지 못하는 앱의 이벤트를 읽을 이유가 없다.
 */
export const appEventChoices = async (deploymentId: string, config: KernelConfig): Promise<ReadonlyArray<AppEventChoice> | undefined> =>
{
    if ((await config.store.getInstance(config.tenantId, deploymentId)) === undefined)
    {
        return undefined;
    }

    const subscriptions = await config.store.listAppSubscriptions(config.tenantId, { deploymentId });
    // ⚠ 앱 서버는 그 배포의 컴퓨터가 뜬 설정의 「앱 자격 증명」으로 호출한다(13단계). 빠진 지켜지는 앱은 닿지 않는 것으로 선다
    const scoped = await withDeploymentCredentials(deploymentId, config);

    return Promise.all((await listApps(config)).map(async (app): Promise<AppEventChoice> =>
    {
        const found = subscriptions.find((subscription) => subscription.appId === app.id);
        const base = { appId: app.id, appName: app.name, ...(found === undefined ? {} : { subscription: view(found) }) };

        if (!hasPermission(await withGrants(app, config), "agent.wake"))
        {
            return { ...base, events: [], unavailable: "permission" };
        }

        const listed = await appEvents(app, scoped);

        return listed.ok ? { ...base, events: listed.value } : { ...base, events: [], unavailable: listed.reason === "unsupported" ? "unsupported" : "unreachable" };
    }));
};

/**
 * 앱 하나가 배포 하나를 선택한 이벤트로 실행하게 구독한다. 이미 구독했으면 선택한 이름으로 바꾼다(더한 이름은 구독하고 뺀 이름은 끊는다).
 *
 * ⚠ 앱은 `agent.wake` 권한을 설치할 때 동의받았어야 한다. 보관한 배포는 구독하지 못한다.
 * ⚠ 이미 구독한 이름도 다시 보낸다. MCP Events 의 구독은 같은 이름 · 인자 · 콜백이면 하나라서 다시 보내도 늘지 않는다.
 */
export const subscribeAppEvents = async (appId: string, deploymentId: string, chosen: ReadonlyArray<string>, config: KernelConfig, now: Date = new Date()): Promise<AppEventsResult<AppSubscriptionView>> =>
{
    // ⚠ 하모니는 조직이 실행하는 길을 열지 못한다(2026-11-08)
    if (await isManagedDeployment(deploymentId, config))
    {
        return fail("managed");
    }

    // ⚠ 다른 사람이 만든 프로젝트를 맡은 배포의 턴은 그 사람의 연결로 돈다. 그 배포를 실행할 앱 이벤트는 만든 사람만 고른다(2026-11-18)
    if (!await controlsDeployment(deploymentId, config))
    {
        return fail("view-only");
    }

    const app = await getApp(appId, config);

    if (app === undefined)
    {
        return fail("missing-app");
    }

    if (!hasPermission(await withGrants(app, config), "agent.wake"))
    {
        return fail("permission");
    }

    const deployment = await config.store.getInstance(config.tenantId, deploymentId);

    if (deployment === undefined || deployment.status === "archived")
    {
        return fail(deployment === undefined ? "missing-deployment" : "archived");
    }

    return withEvents(app, await withDeploymentCredentials(deploymentId, config), async (events): Promise<AppEventsResult<AppSubscriptionView>> =>
    {
        if (!events.capable)
        {
            return fail("unsupported");
        }

        const choice = chooseEvents(chosen, await listAll(events));

        if (!choice.ok)
        {
            return fail(choice.reason === "empty" ? "empty" : "unknown-event");
        }

        const existing = await subscriptionOf(appId, deploymentId, config);
        const record = existing ?? await config.store.saveAppSubscription(config.tenantId, { id: randomUUID(), appId, deploymentId, eventNames: choice.names, secret: newHookSecret(), status: "pending", now: now.toISOString() });

        if (record === undefined)
        {
            return fail("missing-deployment");
        }

        const url = callbackUrl(appId, record.id);
        const added: Array<string> = [];

        try
        {
            for (const name of choice.names)
            {
                await events.request("events/subscribe", subscribeParams(name, url, record.secret));

                if (existing === undefined || !existing.eventNames.includes(name))
                {
                    added.push(name);
                }
            }
        }
        catch (error)
        {
            await Promise.allSettled(added.map(async (name) => events.request("events/unsubscribe", unsubscribeParams(name, url))));

            if (existing === undefined)
            {
                await config.store.deleteAppSubscription(config.tenantId, record.id);
            }

            return fail(failureOf(error));
        }

        await Promise.allSettled(record.eventNames.filter((name) => !choice.names.includes(name)).map(async (name) => events.request("events/unsubscribe", unsubscribeParams(name, url))));

        const saved = await config.store.saveAppSubscription(config.tenantId, { id: record.id, appId, deploymentId, eventNames: choice.names, secret: record.secret, status: "active", now: now.toISOString() });

        return saved === undefined ? fail("missing-deployment") : { ok: true, value: view(saved) };
    }).catch((error: unknown) => fail(failureOf(error)));
};

/** 앱에 구독을 끊는다고 알린다. 앱이 없거나 닿지 않으면 `false` 다 */
const tellUnsubscribe = async (subscription: AppSubscription, config: KernelConfig): Promise<boolean> =>
{
    const app = await getApp(subscription.appId, config);

    if (app === undefined)
    {
        return false;
    }

    const url = callbackUrl(subscription.appId, subscription.id);

    return withEvents(app, await withDeploymentCredentials(subscription.deploymentId, config), async (events) =>
    {
        const results = await Promise.allSettled(subscription.eventNames.map(async (name) => events.request("events/unsubscribe", unsubscribeParams(name, url))));

        return results.every((result) => result.status === "fulfilled");
    }).catch(loggedAs(`앱 이벤트 구독을 풀지 못했어요(${subscription.id})`, false));
};

/**
 * 앱 하나가 배포 하나를 실행하는 구독을 끊는다. 앱에 닿지 않아도 DB 의 구독은 삭제한다. 구독이 없으면 `undefined` 다.
 * 앱이 끊었다고 답했는지(`acknowledged`)를 돌려준다.
 */
export const unsubscribeAppEvents = async (appId: string, deploymentId: string, config: KernelConfig): Promise<{ readonly acknowledged: boolean } | "view-only" | undefined> =>
{
    if (!await controlsDeployment(deploymentId, config))
    {
        return "view-only";
    }

    const existing = await subscriptionOf(appId, deploymentId, config);

    if (existing === undefined)
    {
        return undefined;
    }

    const acknowledged = await tellUnsubscribe(existing, config);

    await config.store.deleteAppSubscription(config.tenantId, existing.id);

    return { acknowledged };
};

/** 앱을 삭제하거나 배포를 보관할 때 그 앱 · 그 배포의 구독을 모두 끊는다. 끊은 수를 돌려준다 */
export const detachAppEvents = async (filter: { readonly appId: string } | { readonly deploymentId: string }, config: KernelConfig): Promise<number> =>
{
    const subscriptions = await config.store.listAppSubscriptions(config.tenantId, filter);

    for (const subscription of subscriptions)
    {
        await tellUnsubscribe(subscription, config);
        await config.store.deleteAppSubscription(config.tenantId, subscription.id);
    }

    return subscriptions.length;
};

/**
 * 앱을 실행 주체의 목록에서 뺀다(2026-11-18). 그 사람의 연결과 동의를 걷고, 그 조직에서 마지막으로 뺀 사람이면 이벤트 구독 · 남은 연결도 걷는다.
 * 추가한 앱이 아니면 `false` 다.
 *
 * ⚠ **도구 정책 줄은 삭제하지 않는다**(2026-11-08). 구성원도 앱을 삭제할 수 있으니, 삭제하면서 소유자가 건 「막기」 · 「승인 필요」가 사라지면 같은 번호로
 * 다시 설치해 한계를 벗는다. 정책을 삭제하는 길은 소유자의 도구 권한 창구(정하지 않음으로 되돌리기)뿐이다.
 */
/** 앱 하나의 연결 · 동의 · 에이전트 계정 · 이벤트 구독을 모두 걷는다. 삭제와 조직 앱의 보관(`org-apps.ts`)이 함께 쓴다 */
export const forgetAppAccess = async (appId: string, config: KernelConfig): Promise<void> =>
{
    await detachAppEvents({ appId }, config);
    await forgetAppGrant(appId, config);
    await forgetAppCredentials(appId, config);
};

export const removeApp = async (appId: string, config: KernelConfig): Promise<boolean> =>
{
    const installation = await myInstallation(appId, config);

    if (installation === undefined)
    {
        return false;
    }

    // ⚠ 조직 앱의 등록 줄은 보관으로만 걷는다(`archiveOrgApp`). 그 밖의 앱은 그 조직에서 마지막으로 빼는 사람이 조직에 남은 동의 · 구독 · 연결을 걷는다.
    //   구독을 끊는다고 앱에 알리려면 아직 추가한 앱이어야 해서 줄을 빼기 전에 걷는다
    const last = installation.source?.kind !== "org" && (await config.store.listAppInstallers(config.tenantId, appId)).every((row) => row.userId === installation.userId);

    if (last)
    {
        await forgetAppAccess(appId, config);
    }
    else
    {
        // ⚠ 앱은 사람마다 추가한다(2026-11-18). 다른 사람이 아직 쓰면 내 연결과 내 동의만 걷고, 다른 사람의 줄 · 연결 · 동의는 그대로다
        await disconnectApp(appId, config);
        await forgetAppGrant(appId, config);
    }

    return uninstallApp(appId, config);
};
