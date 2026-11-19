import { fold, type SessionEvent } from "@os-playground/session";

import { getApp } from "./apps";
import { type KernelConfig } from "./config";
import { sessionGrant, type SessionGrant } from "./grants";
import { contextOf, loadSession } from "./registry";
import { sendMessage } from "./turns";

/**
 * 화면이 세션에 하는 일. 창의 호스트가 화면의 요청을 받아 여기로 넘긴다(`POST /api/sessions/[id]/widgets/[toolUseId]`).
 *
 * ⚠ **어느 앱의 화면인지는 DB 가 정한다.** 그 세션의 `app.widget` 이벤트에서 앱을 찾는다. 창이 보낸 앱 번호를 믿지 않는다.
 * ⚠ 말 보내기 · 문맥 붙이기 · 화면 상태 저장은 권한을 묻지 않는다. Claude 와 ChatGPT 가 모든 화면에 허용하는 일이다(`manifest.ts`).
 * ⚠ 화면이 보낸 메시지는 그 세션에서 사람이 마지막으로 선택한 모델 · 노력 · 권한 방식으로 나간다. 선택한 값을 넘기지 않으면 실물 턴이
 *    커널의 기본 모델로 열린다.
 * ⚠ 화면 상태와 문맥은 세션의 이벤트(`app.state` · `app.context`)로 DB 에 남는다. 화면을 다시 띄우거나 창을 새로 열어도 이어진다.
 * ⚠ 화면 상태는 64KB 까지 받는다. DB 의 이벤트가 화면 상태로 불어나지 않게 한다.
 */
const STATE_LIMIT = 64 * 1024;

export type WidgetAction =
    | { readonly kind: "message"; readonly text: string }
    | { readonly kind: "context"; readonly text: string }
    | { readonly kind: "state"; readonly state: unknown };

export type WidgetActionResult = "sent" | "queued" | "saved" | "missing" | "too-large" | "view-only";

const widgetOf = (events: ReadonlyArray<SessionEvent>, toolUseId: string): Extract<SessionEvent, { kind: "app.widget" }> | undefined =>
    events.find((event): event is Extract<SessionEvent, { kind: "app.widget" }> => event.kind === "app.widget" && event.toolUseId === toolUseId);

export const widgetAction = async (sessionId: string, toolUseId: string, action: WidgetAction, config: KernelConfig): Promise<WidgetActionResult> =>
{
    const session = await loadSession(sessionId, config);
    const widget = session === undefined ? undefined : widgetOf(session.events.map((timed) => timed.event), toolUseId);
    const app = widget === undefined ? undefined : await getApp(widget.appId, config);

    if (session === undefined || widget === undefined || app === undefined)
    {
        return "missing";
    }

    const emit = contextOf(session, "", new AbortController().signal).emit;

    switch (action.kind)
    {
        case "message":
        {
            const options = fold(session.events.map((timed) => timed.event)).lastOptions;
            const sent = await sendMessage(sessionId, { text: action.text, ...(options === undefined ? {} : { options }) }, config);

            return sent === "missing" ? "missing" : sent;
        }
        case "context":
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

/** 화면에 줄 키. 그 세션이 이 창의 테넌트에 있고 호출하는 쪽이 볼 수 있을 때만 준다(12b: 남의 DM 을 읽는 키를 주지 않는다) */
export const widgetGrant = async (appId: string, sessionId: string, config: KernelConfig): Promise<SessionGrant | undefined> =>
    (await loadSession(sessionId, config)) === undefined || (await getApp(appId, config)) === undefined ? undefined : sessionGrant(appId, sessionId, config.tenantId);
