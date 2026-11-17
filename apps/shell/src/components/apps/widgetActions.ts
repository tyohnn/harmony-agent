import {
    acceptedModes,
    displayModeOf,
    externalLink,
    failure,
    initializeResult,
    nextPlace,
    progress,
    reply,
    type DisplayMode,
    type HostAction,
    type RequestId,
    type WidgetPlace,
    withWidgetSession,
} from "@os-playground/apps";
import type { CallWidget } from "@os-playground/session";

import { callTool, fileDownloadUrl, readResource, uploadWidgetFile, widgetList, widgetRequest, type Outcome, type WidgetResource } from "@/lib/appsApi";

import { historyStep, widgetEntry } from "./frameHistory";
import { initialMessages, type FrameSnapshot } from "./frameSync";
import type { WidgetHost } from "./WidgetStage";

/**
 * 화면이 보낸 일 하나를 호스트의 일로 옮긴다. `WidgetFrame` 이 다리에서 읽은 일(`readAction`)을 여기에 넘긴다.
 *
 * ⚠ **화면이 호출한 도구는 진행을 받는다(7b).** 화면이 `_meta.progressToken` 을 주었으면 앱 서버의 진행을 `notifications/progress` 로
 *    건네고, 앱이 알리지 않는 동안에는 10초마다 진행을 보내 화면의 SDK 가 기다림을 끝내지 않게 한다(ext-apps 의 `callServerTool` 이
 *    `resetTimeoutOnProgress` 로 기다린다). 화면이 `notifications/cancelled` 를 보내면 그 요청을 끊고 답하지 않는다(MCP 의 취소).
 * ⚠ 모달 안의 화면(`variant.kind === "modal"`)이 닫기를 호출하면 모달을 닫는다. 표시 방식은 바꾸지 않는다.
 * ⚠ 화면 상태는 250ms 모아 한 번 저장한다. ChatGPT 문서가 상호작용마다 호출하라고 해서 자주 온다.
 * ⚠ 화면이 호출한 도구의 답에도 화면 번호(`_meta["openai/widgetSessionId"]`)를 담는다. 도구가 연결이나 더 넓은 범위를 청하면(securitySchemes ·
 *    `mcp/www_authenticate` · 401 · 403) 그 화면 아래에 연결하기를 세운다.
 * ⚠ 바깥 링크는 앱이 적은 되돌아올 곳(`redirect_domains`)이면 바로 열고 `redirectUrl` 을 붙이며, 그 밖은 사람에게 묻는다(`externalLink`).
 */
export const INLINE_MAX = 560;

export const INLINE_MIN = 96;

const HEARTBEAT_MS = 10_000;

export type FrameVariant = { readonly kind: "main" } | { readonly kind: "modal"; readonly uri: string; readonly params?: unknown };

/** iframe 하나의 값. 화면을 다시 로드하면 새로 선다. 대화 · 사이드 패널 · 크게 보기 · 작은 패널 사이를 옮겨도 같은 iframe 이라 그대로다 */
export interface Live
{
    /** 화면이 `ui/initialize` 에서 받는다고 적은 표시 방식 */
    initModes?: ReadonlyArray<DisplayMode>;
    initialized: boolean;
    /** 프록시에 화면의 HTML 을 보냈는지. 한 번만 보낸다 */
    delivered: boolean;
    /** 화면이 지금 아는 값. 문서를 지을 때 처음 정하고, 바뀐 값을 보낼 때마다 고친다 */
    shown?: FrameSnapshot;
    timer?: ReturnType<typeof setTimeout>;
    /** 화면 안의 기록에서 지금 깊이. 셸의 기록과 맞춘다(`frameHistory.ts`) */
    depth?: number;
    /** 이 화면(마운트) 하나의 번호(`openai/widgetSessionId`). 문서를 지을 때 짓고, 다시 로드되면 새로 짓는다. 위치를 옮겨도 그대로다 */
    widgetSessionId?: string;
    /** 화면이 스스로 댓글의 고정점을 선택한다고 적었는지(`os-playground/comments`) */
    selfAnchoring?: boolean;
    /** 댓글 스크립트가 준비됐는지(`os/comments-ready`). 준비되기 전에 보낸 모드와 핀은 연결할 수 없다 */
    commentsReady?: boolean;
    /** 실행되는 도구 호출. 화면이 멈추면 끊는다 */
    readonly calls: Map<string, AbortController>;
}

export interface ActionContext
{
    readonly post: (message: unknown) => void;
    readonly live: Live;
    readonly host: WidgetHost;
    readonly toolUseId: string;
    readonly widget: CallWidget;
    readonly got: WidgetResource;
    /** 화면이 선 위치. 앱에게는 그 위치의 표시 방식으로 알린다 */
    readonly place: WidgetPlace;
    /** 화면이 받는 높이. 층에 떴으면 층에서 받은 높이다 */
    readonly maxHeight: number;
    /** 사이드 패널의 너비. 사이드 패널에 선 화면만 받는다 */
    readonly width?: number;
    readonly theme: "light" | "dark";
    readonly locale: string;
    readonly variant: FrameVariant;
    readonly snapshot: () => FrameSnapshot;
    readonly setHeight: (height: number) => void;
    /** 지금의 댓글 모드와 핀을 화면에 보낸다 */
    readonly pushComments: () => void;
}

/** 세션에 하는 일. 드라이브의 링크로 연 화면은 세션이 없어 하지 않는다 */
const inSession = async <T>(sessionId: string | undefined, work: (sessionId: string) => Promise<Outcome<T>>): Promise<Outcome<T>> =>
    (sessionId === undefined ? { ok: false, error: "세션 밖에서 연 화면이라 세션에 보낼 수 없어요." } : work(sessionId));

const answer = async <T>(context: ActionContext, id: RequestId, work: Promise<Outcome<T>>, shape: (value: T) => unknown): Promise<void> =>
{
    const result = await work;

    context.post(result.ok ? reply(id, shape(result.value)) : failure(id, -32000, result.error));
};

/** 화면이 호출한 도구. 진행을 건네고, 앱이 알리지 않는 동안에는 기다림이 끝나지 않게 진행을 보낸다 */
const callWithProgress = async (context: ActionContext, action: Extract<HostAction, { kind: "call-tool" }>): Promise<void> =>
{
    const controller = new AbortController();
    const key = String(action.id);
    const token = action.progressToken;
    let heard = false;
    let beats = 0;
    const beat = token === undefined ? undefined : setInterval(() =>
    {
        if (!heard)
        {
            beats += 1;
            context.post(progress(token, beats));
        }
    }, HEARTBEAT_MS);

    context.live.calls.set(key, controller);

    const result = await callTool(context.widget.appId, action.name, action.arguments, context.host.sessionId, {
        locale: context.locale,
        signal: controller.signal,
        onProgress: (step) =>
        {
            heard = true;

            if (token !== undefined)
            {
                context.post(progress(token, step.progress, step.total, step.message));
            }
        },
    });

    clearInterval(beat);
    context.live.calls.delete(key);

    if (result === "cancelled")
    {
        return;
    }

    if (!result.ok && result.connect === true)
    {
        context.host.needConnect(context.toolUseId);
    }

    const sessionId = context.live.widgetSessionId;

    context.post(result.ok ? reply(action.id, sessionId === undefined ? result.value : withWidgetSession(result.value, sessionId)) : failure(action.id, -32000, result.error));
};

/** 바깥 링크. 되돌아올 곳의 목록에 든 곳은 바로 열고, 그 밖은 사람에게 묻는다. 열지 않으면 화면에 거절로 답한다 */
const openLink = async (context: ActionContext, action: Extract<HostAction, { kind: "open-link" }>): Promise<void> =>
{
    const link = externalLink(action.url, context.got.meta, { redirect: action.redirect === true, returnUrl: window.location.href });

    if (link === undefined)
    {
        context.post(failure(action.id, -32602, "Invalid URL"));

        return;
    }

    const open = link.trusted || await context.host.confirmLink(context.got.name ?? context.widget.tool, link.url);

    if (open)
    {
        window.open(link.url, "_blank", "noopener,noreferrer");
    }

    context.post(open ? reply(action.id, {}) : failure(action.id, -32000, "Link declined"));
};

export const runAction = async (action: HostAction, context: ActionContext): Promise<void> =>
{
    const { post, live, host, toolUseId, widget, got, place, variant } = context;
    const { sessionId } = host;

    switch (action.kind)
    {
        case "initialize":
            live.initModes = action.displayModes;
            live.selfAnchoring = action.selfAnchoring;
            live.initialized = false;
            host.declare(toolUseId, acceptedModes(action.displayModes, got.meta));
            post(reply(action.id, initializeResult({
                toolUseId,
                tool: { name: widget.tool },
                theme: context.theme,
                displayMode: displayModeOf(place),
                maxHeight: context.maxHeight,
                ...(context.width === undefined ? {} : { width: context.width }),
                locale: context.locale,
                timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                permissions: got.sandbox.permissions,
            })));

            return;
        case "initialized":
            live.initialized = true;

            for (const message of initialMessages(context.snapshot()))
            {
                post(message);
            }

            return;
        case "ping":
            post(reply(action.id, {}));

            return;
        case "call-tool":
            return callWithProgress(context, action);
        case "cancel":
            live.calls.get(String(action.requestId))?.abort();

            return;
        case "list-tools":
            return answer(context, action.id, widgetList(widget.appId, "tools", sessionId), (value) => value);
        case "list-resources":
            return answer(context, action.id, widgetList(widget.appId, "resources", sessionId), (value) => value);
        case "list-templates":
            return answer(context, action.id, widgetList(widget.appId, "templates", sessionId), (value) => value);
        case "read-resource":
            return answer(context, action.id, readResource(widget.appId, action.uri, sessionId), (read) => ({
                contents: [{ uri: action.uri, mimeType: read.mimeType ?? "text/html", text: read.html, ...(read.meta === undefined ? {} : { _meta: read.meta }) }],
            }));
        case "send-message":
            return answer(context, action.id, inSession(sessionId, (id) => widgetRequest(id, toolUseId, { action: "message", text: action.text })), () => ({}));
        case "model-context":
            return answer(context, action.id, inSession(sessionId, (id) => widgetRequest(id, toolUseId, { action: "context", text: action.text })), () => ({}));
        case "upload-file":
            return answer(context, action.id, inSession(sessionId, (id) => uploadWidgetFile(id, toolUseId, { name: action.name, mimeType: action.mimeType, data: action.data })), (value) => value);
        case "file-url":
            return answer(context, action.id, inSession(sessionId, (id) => fileDownloadUrl(id, action.fileId)), (value) => value);
        case "select-files":
            post(reply(action.id, await host.pickFiles()));

            return;
        case "request-modal":
            host.openModal({ toolUseId, widget, uri: action.template ?? (variant.kind === "modal" ? variant.uri : widget.resourceUri), ...(action.params === undefined ? {} : { params: action.params }) });
            post(reply(action.id, {}));

            return;
        case "display-mode":
        {
            const next = variant.kind === "modal" ? place : nextPlace(action.mode, acceptedModes(live.initModes, got.meta), place);

            post(reply(action.id, { mode: displayModeOf(next) }));

            if (variant.kind === "main")
            {
                host.setPlace(toolUseId, next);
            }

            return;
        }
        case "open-link":
            return openLink(context, action);
        case "open-in-app":
            if (variant.kind === "main")
            {
                host.setOpenInApp(toolUseId, action.href);
            }

            return;
        case "navigation":
        {
            if (variant.kind !== "main")
            {
                return;
            }

            // ⚠ 화면이 앞으로 갔으면 셸의 기록에 항목을 더하고, 스스로 뒤로 갔으면 셸의 기록도 그만큼 거스른다
            const step = historyStep(live.depth ?? 0, action.depth);

            live.depth = action.depth;
            host.setDepth(toolUseId, action.depth);

            if (step.kind === "push")
            {
                window.history.pushState(widgetEntry(window.history.state, toolUseId, action.depth), "");
            }
            else if (step.kind === "go")
            {
                window.history.go(step.delta);
            }

            return;
        }
        case "set-state":
            // ⚠ 화면이 저장한 값은 화면이 이미 안다. DB 를 돌아온 같은 값을 다시 알리지 않게 `shown` 도 고친다
            host.states.set(toolUseId, action.state);
            live.shown = live.shown === undefined ? undefined : { ...live.shown, state: action.state };
            clearTimeout(live.timer);
            live.timer = setTimeout(() => void inSession(sessionId, (id) => widgetRequest(id, toolUseId, { action: "state", state: action.state })), 250);

            return;
        case "close":
            if (variant.kind === "modal")
            {
                host.closeModal();
            }
            else
            {
                host.setPlace(toolUseId, "inline");
            }

            if (action.id !== undefined)
            {
                post(reply(action.id, {}));
            }

            return;
        case "size":
            if (action.height !== undefined)
            {
                context.setHeight(Math.min(INLINE_MAX, Math.max(INLINE_MIN, Math.ceil(action.height))));
            }

            return;
        case "log":
            return;
        case "comments-ready":
            live.commentsReady = true;
            context.pushComments();

            return;
        case "anchor":
            // ⚠ 댓글 모드를 켠 화면이 보낸 고정점만 받는다. 모드가 꺼진 화면이 보낸 것은 버린다
            if (variant.kind === "main" && host.comments?.modeOf(toolUseId) === true)
            {
                host.comments.setDraft({ toolUseId, anchor: action.anchor, rect: action.rect });
            }

            return;
        case "pin-open":
            if (variant.kind === "main" && host.comments !== undefined && host.comments.thread(action.threadId)?.toolUseId === toolUseId)
            {
                host.comments.open({ threadId: action.threadId, toolUseId, ...(action.rect === undefined ? {} : { rect: action.rect }) });
            }

            return;
        case "pins-offscreen":
            if (variant.kind === "main")
            {
                host.comments?.setOffscreen(toolUseId, action.count);
            }

            return;
        case "invalid":
            post(failure(action.id, -32602, action.message));

            return;
        case "unknown":
            if (action.id !== undefined)
            {
                post(failure(action.id, -32601, "Method not found"));
            }

            return;
    }
};
