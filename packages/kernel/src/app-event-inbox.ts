import { appEventWake, challengeReply, hasPermission, readIncoming } from "@os-playground/apps";

import { withGrants } from "./app-consent";
import { getApp } from "./apps";
import { type KernelConfig } from "./config";
import { verifyHook, type HookHeaders } from "./hooks";
import { wakeByEvent, type EventResult } from "./wake";

/**
 * 설치한 앱의 MCP Events 를 받는 콜백(8b). 창의 `POST /api/apps/<앱>/events/<구독>` 이 받은 바이트 그대로 넘긴다.
 *
 * 턴은 「구독 찾기 → 서명 확인 → 본문 읽기 → 실행하기」다.
 *
 * - 서명은 들어오는 웹훅과 같은 Standard Webhooks 이고(`hooks.ts`), 비밀은 그 구독을 만들 때 우리가 앱에 넘긴 것이다.
 * - 확인 요청(`type: "verification"`)도 서명을 확인한 뒤에 `challenge` 를 돌려준다. 구독을 보내는 중(`pending`)에도 답한다.
 * - 이벤트는 구독이 받기로 한 이름이고 구독이 `active` 일 때만 실행한다. 실행하는 일은 들어오는 웹훅과 같은 `wakeByEvent` 가 한다.
 *
 * ⚠ 없는 구독 · 다른 앱의 구독 · 틀린 서명은 모두 같은 거절(`rejected`)이다. 밖에서 어느 구독이 있는지 알 수 없게 한다.
 * ⚠ 같은 `webhook-id` 로 다시 온 이벤트는 실행을 다시 잡지 않는다. 실행의 이벤트 번호가 `<앱>/<webhook-id>` 라 DB 가 한 번만 받는다.
 * ⚠ 앱을 삭제했거나 `agent.wake` 권한을 거두었거나 배포가 없으면 `gone` 이다. 창구는 410 으로 답해 앱이 더 보내지 않게 한다.
 * ⚠ 초안의 제어 알림(`gap` · `terminated`)은 받기만 하고 아무것도 하지 않는다. ChatGPT 도 이 둘을 받지 않는다.
 */
export type AppEventResult =
    | { readonly kind: "rejected" }
    | { readonly kind: "challenge"; readonly reply: { readonly challenge: string } }
    | { readonly kind: "malformed" }
    | { readonly kind: "ignored"; readonly reason: "control" | "not-subscribed" }
    | { readonly kind: "gone" }
    | Exclude<EventResult, { readonly kind: "missing" }>;

export const receiveAppEvent = async (
    appId: string,
    subscriptionId: string,
    request: { readonly headers: HookHeaders; readonly body: string },
    config: KernelConfig,
    now: Date = new Date(),
): Promise<AppEventResult> =>
{
    const subscription = await config.store.getAppSubscription(config.tenantId, subscriptionId);

    if (subscription === undefined || subscription.appId !== appId || verifyHook(subscription.secret, request.headers, request.body, now) !== "ok")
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

    // ⚠ 앱은 사람마다 추가한다(2026-11-18). 구독은 사람이 배포에 건 것이라, 그 조직에서 그 앱을 추가한 사람이 남아 있을 때만 받는다. 실행한 턴이 무엇을 싣는지는
    //   그 턴의 실행 주체가 정한다(`turn-real.ts`)
    const installer = (await config.store.listAppInstallers(config.tenantId, appId))[0]?.userId;
    const app = installer === undefined ? undefined : await getApp(appId, { ...config, runner: { kind: "person", userId: installer } });
    const deployment = await config.store.getInstance(config.tenantId, subscription.deploymentId);

    if (app === undefined || !hasPermission(await withGrants(app, config), "agent.wake") || deployment === undefined)
    {
        return { kind: "gone" };
    }

    const wake = appEventWake(subscription, { webhookId: request.headers.id ?? "", name: incoming.name }, deployment, app);

    if (wake === undefined)
    {
        return { kind: "ignored", reason: "not-subscribed" };
    }

    const result = await wakeByEvent(wake.deploymentId, { id: wake.eventId, body: request.body, text: wake.text, target: wake.target, source: wake.source }, config, now);

    return result.kind === "missing" ? { kind: "gone" } : result;
};
