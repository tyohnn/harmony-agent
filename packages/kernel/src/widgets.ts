import { hasPermission } from "@os-playground/apps";
import type { SessionEvent } from "@os-playground/session";

import { getApp } from "./apps";
import { readConfig, type KernelConfig } from "./config";
import { sessionGrant, type SessionGrant } from "./grants";
import { contextOf, loadSession } from "./registry";
import { sendMessage } from "./turns";

/**
 * 화면이 세션에 하는 일. 창의 호스트가 화면의 요청을 받아 여기로 넘긴다(`POST /api/sessions/[id]/widgets/[toolUseId]`).
 *
 * ⚠ **어느 앱의 화면인지는 장부가 정한다.** 그 세션의 `app.widget` 사건에서 앱을 찾고, 그 앱의 권한으로 판정한다. 창이 보낸 앱
 *    번호를 믿지 않는다.
 * ⚠ 말 보내기는 `message.send`, 문맥 붙이기는 `context.add` 권한이 있어야 한다. 화면 상태는 그 화면의 것이라 권한을 묻지 않는다.
 * ⚠ 화면 상태와 문맥은 세션의 사건(`app.state` · `app.context`)으로 장부에 남는다. 화면을 다시 띄우거나 창을 새로 열어도 이어진다.
 * ⚠ 화면 상태는 64KB 까지 받는다. 장부의 사건이 화면 상태로 불어나지 않게 한다.
 */
const STATE_LIMIT = 64 * 1024;

export type WidgetAction =
    | { readonly kind: "message"; readonly text: string }
    | { readonly kind: "context"; readonly text: string }
    | { readonly kind: "state"; readonly state: unknown };

export type WidgetActionResult = "sent" | "queued" | "saved" | "missing" | "forbidden" | "too-large";

const widgetOf = (events: ReadonlyArray<SessionEvent>, toolUseId: string): Extract<SessionEvent, { kind: "app.widget" }> | undefined =>
    events.find((event): event is Extract<SessionEvent, { kind: "app.widget" }> => event.kind === "app.widget" && event.toolUseId === toolUseId);

export const widgetAction = async (sessionId: string, toolUseId: string, action: WidgetAction, config: KernelConfig = readConfig()): Promise<WidgetActionResult> =>
{
    const session = await loadSession(sessionId, config);
    const widget = session === undefined ? undefined : widgetOf(session.events.map((timed) => timed.event), toolUseId);
    const app = widget === undefined ? undefined : getApp(widget.appId, config);

    if (session === undefined || widget === undefined || app === undefined)
    {
        return "missing";
    }

    const emit = contextOf(session, "", new AbortController().signal).emit;

    switch (action.kind)
    {
        case "message":
        {
            if (!hasPermission(app, "message.send"))
            {
                return "forbidden";
            }

            const sent = await sendMessage(sessionId, { text: action.text }, config);

            return sent === "missing" ? "missing" : sent;
        }
        case "context":
            if (!hasPermission(app, "context.add"))
            {
                return "forbidden";
            }

            emit({ kind: "app.context", appId: app.id, toolUseId, text: action.text });

            return "saved";
        case "state":
            if ((JSON.stringify(action.state) ?? "").length > STATE_LIMIT)
            {
                return "too-large";
            }

            emit({ kind: "app.state", toolUseId, state: action.state });

            return "saved";
    }
};

/** 화면에 줄 열쇠. 그 세션이 이 창의 테넌트에 있을 때만 준다 */
export const widgetGrant = async (appId: string, sessionId: string, config: KernelConfig = readConfig()): Promise<SessionGrant | undefined> =>
    (await config.store.getSession(config.tenantId, sessionId)) === undefined || getApp(appId, config) === undefined ? undefined : sessionGrant(appId, sessionId);
