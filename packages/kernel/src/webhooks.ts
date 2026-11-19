import { appToolOf, endedWebhooks, webhookOf, webhooksFor, type WebhookDelivery } from "@os-playground/apps";
import type { SessionEvent } from "@os-playground/session";

import { listApps } from "./apps";
import type { KernelConfig } from "./config";
import { withSessionRunner } from "./runner";
import { guardedFetch } from "./egress";
import { messagesUrl, sessionGrant } from "./grants";
import { loggedAs } from "./failure";

/**
 * 앱에 웹훅을 보낸다. DB 에 이벤트가 덧붙은 뒤(`registry.ts` 의 `persister`)와 세션을 보관하거나 삭제한 뒤(`catalog.ts`)에 호출한다.
 *
 * ⚠ **보내고 기다리지 않는다.** 앱이 늦거나 죽어도 세션의 흐름과 DB 에는 아무 일이 없다. 3초가 지나면 끊고 실패는 버린다.
 * ⚠ 본문은 종류와 번호와 읽기 API 의 주소(`messages_url`)뿐이다. 그 세션을 읽는 키는 머리 `x-os-playground-token` 에 싣는다.
 * ⚠ 녹화를 재생한 세션도 이벤트가 DB 에 덧붙으므로 웹훅이 간다. e2e 가 그것으로 앱이 센 수를 잰다.
 * ⚠ 웹훅이 될 수 없는 이벤트(흘러나오는 조각 · 훅 등)에는 설치한 앱도 읽지 않는다.
 * ⚠ 기다리는 것은 설치한 앱을 읽는 데까지다. 보내기는 기다리지 않는다.
 */
const TIMEOUT_MS = 3_000;

export type Send = (url: string, init: RequestInit) => Promise<unknown>;

const deliver = (deliveries: ReadonlyArray<WebhookDelivery>, tenantId: string, send: Send): void =>
{
    for (const delivery of deliveries)
    {
        const url = delivery.app.webhook?.url;

        if (url === undefined)
        {
            continue;
        }

        const grant = sessionGrant(delivery.app.id, delivery.payload.session_id, tenantId);

        void send(url, {
            method: "POST",
            headers: { "content-type": "application/json", "x-os-playground-token": grant.token },
            body: JSON.stringify({ ...delivery.payload, messages_url: messagesUrl(delivery.app.id, delivery.payload.session_id) }),
            signal: AbortSignal.timeout(TIMEOUT_MS),
        }).catch(loggedAs(`앱에 웹훅을 보내지 못했어요(${delivery.app.id})`, undefined));
    }
};

/** DB 에 덧붙은 이벤트 하나를 구독한 앱에 알린다 */
export const notifyApps = async (config: KernelConfig, sessionId: string, event: SessionEvent, firstStart: boolean, send: Send = guardedFetch): Promise<void> =>
{
    const owner = event.kind === "tool.called" ? appToolOf(event.name)?.appId ?? "" : "";

    if (webhookOf(event, owner, firstStart) === undefined)
    {
        return;
    }

    // ⚠ 그 세션의 실행 주체가 추가한 앱에만 알린다(2026-11-18)
    deliver(webhooksFor(await listApps(await withSessionRunner(sessionId, config)), event, { sessionId, firstStart, at: new Date().toISOString() }), config.tenantId, send);
};

/** 세션을 보관하거나 삭제했다 */
export const notifyEnded = async (config: KernelConfig, sessionId: string, send: Send = guardedFetch): Promise<void> =>
    deliver(endedWebhooks(await listApps(await withSessionRunner(sessionId, config)), sessionId, new Date().toISOString()), config.tenantId, send);
