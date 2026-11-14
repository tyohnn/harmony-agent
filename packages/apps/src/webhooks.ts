import type { SessionEvent } from "@os-playground/session";

import type { AppManifest, WebhookEvent } from "./manifest";
import { appToolOf } from "./tools";

/**
 * 앱에 보내는 웹훅. DB 에 이벤트가 덧붙을 때 서버가 구독한 앱에 보낸다(Managed Agents 의 웹훅처럼).
 *
 * ⚠ **종류와 번호만 싣는다.** 대화의 내용은 싣지 않고, 앱이 읽기 API(`conversation.ts`)로 가져간다. 그래야 권한이 한 곳에서
 *    걸리고, 웹훅이 새거나 늦어도 내용이 따라 나가지 않는다.
 * ⚠ **종류는 굵게 넷이다.** 세션이 열림 · 턴이 끝남 · 그 앱의 도구가 불림 · 세션이 끝남(보관 · 삭제). 훅 하나하나는 보내지 않는다.
 * ⚠ `session.started` 이벤트는 턴마다 온다(턴마다 SDK 를 새로 연다). 웹훅은 그 세션의 첫 것만 보낸다.
 */
export interface WebhookPayload
{
    readonly type: WebhookEvent;
    readonly app_id: string;
    readonly session_id: string;
    readonly tool_use_id?: string;
    readonly occurred_at: string;
}

export interface WebhookDelivery
{
    readonly app: AppManifest;
    readonly payload: WebhookPayload;
}

export interface Occurrence
{
    readonly sessionId: string;
    /** 이 이벤트가 그 세션의 첫 `session.started` 인가 */
    readonly firstStart: boolean;
    readonly at: string;
}

/** 이벤트 하나가 그 앱에 어느 웹훅이 되는지. 되지 않으면 `undefined` */
export const webhookOf = (event: SessionEvent, appId: string, firstStart: boolean): { readonly type: WebhookEvent; readonly toolUseId?: string } | undefined =>
{
    switch (event.kind)
    {
        case "session.started":
            return firstStart ? { type: "session.started" } : undefined;
        case "session.finished":
        case "session.failed":
        case "turn.interrupted":
            return { type: "session.turn_finished" };
        case "tool.called":
            return appToolOf(event.name)?.appId === appId ? { type: "app.tool_called", toolUseId: event.toolUseId } : undefined;
        default:
            return undefined;
    }
};

const subscribed = (app: AppManifest, type: WebhookEvent): boolean => app.webhook?.events.includes(type) === true;

export const webhooksFor = (apps: ReadonlyArray<AppManifest>, event: SessionEvent, occurrence: Occurrence): ReadonlyArray<WebhookDelivery> =>
    apps.flatMap((app): ReadonlyArray<WebhookDelivery> =>
    {
        const found = webhookOf(event, app.id, occurrence.firstStart);

        return found === undefined || !subscribed(app, found.type)
            ? []
            : [{
                app,
                payload: {
                    type: found.type,
                    app_id: app.id,
                    session_id: occurrence.sessionId,
                    ...(found.toolUseId === undefined ? {} : { tool_use_id: found.toolUseId }),
                    occurred_at: occurrence.at,
                },
            }];
    });

/** 세션을 보관하거나 삭제했다. 이벤트가 아니라 DB 의 꼬리표가 바뀐 것이라 따로 만든다 */
export const endedWebhooks = (apps: ReadonlyArray<AppManifest>, sessionId: string, at: string): ReadonlyArray<WebhookDelivery> =>
    apps.filter((app) => subscribed(app, "session.ended")).map((app) => ({ app, payload: { type: "session.ended", app_id: app.id, session_id: sessionId, occurred_at: at } }));
