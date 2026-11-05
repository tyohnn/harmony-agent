"use client";

import { use, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
    contextChanged,
    cspOf,
    failure,
    initializeResult,
    nextMode,
    openAiGlobals,
    readAction,
    reply,
    SESSION_META,
    setGlobals,
    toolInput,
    toolResult,
    type DisplayMode,
    type HostAction,
} from "@os-playground/apps";
import type { CallWidget } from "@os-playground/session";
import { Button } from "@os-playground/ui/components/button";
import { X } from "@os-playground/ui/icons";

import { callTool, readResource, widgetRequest, type Outcome, type SessionGrant } from "@/lib/appsApi";

import { WIDGET_LABELS } from "./labels";
import { widgetDocument } from "./openaiShim";
import { WidgetHostContext, type WidgetHost } from "./WidgetStage";

/**
 * 앱의 화면 하나. 도구의 답에 붙은 화면 틀을 iframe 에 띄우고, 화면이 보낸 JSON-RPC 를 호스트의 일로 옮긴다.
 *
 * ⚠ **iframe 은 `sandbox="allow-scripts allow-forms"` 의 `srcdoc` 이다.** 출처가 따로(opaque) 서서 창의 쿠키와 API 를 쓰지 못하고,
 *    화면이 할 수 있는 일은 이 다리를 지난다. MCP Apps 명세의 이중 iframe(샌드박스 프록시)은 v0 에 두지 않았다(`docs/findings.md`).
 * ⚠ **다리는 하나다.** MCP Apps 화면의 메시지와 `window.openai` 흉내의 메시지를 같은 `readAction` 이 읽는다.
 * ⚠ 도구 답의 `_meta["os-playground/session"]` 에 그 세션을 읽는 열쇠를 더해 화면에 준다(MCP Apps 의 tool-result 와
 *    `window.openai.toolResponseMetadata` 둘 다). 화면이 부른 도구에는 서버가 같은 열쇠를 싣는다.
 * ⚠ 호스트는 화면이 `ui/notifications/initialized` 를 보내기 전에는 MCP Apps 알림을 보내지 않는다(명세). `window.openai` 흉내는
 *    문서에 처음 값을 싣고 시작하므로 그 알림을 기다리지 않는다.
 * ⚠ 화면 상태는 250ms 모아 한 번 저장한다. ChatGPT 문서가 상호작용마다 부르라고 해서 자주 온다.
 */
const INLINE_MAX = 560;

const INLINE_MIN = 96;

const LOCALE = "ko-KR";

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** 도구의 답에 그 세션을 읽는 열쇠를 더한다 */
const resultWith = (result: unknown, grant: SessionGrant | undefined): Record<string, unknown> =>
{
    const base = isRecord(result) ? result : {};
    const meta = isRecord(base._meta) ? base._meta : {};

    return grant === undefined ? base : { ...base, _meta: { ...meta, [SESSION_META]: grant } };
};

interface FrameProps
{
    readonly host: WidgetHost;
    readonly toolUseId: string;
    readonly widget: CallWidget;
    readonly mode: DisplayMode;
}

function WidgetFrame({ host, toolUseId, widget, mode }: FrameProps)
{
    const frame = useRef<HTMLIFrameElement>(null);
    const [resource, setResource] = useState(() => host.resources.get(toolUseId) ?? null);
    const [doc, setDoc] = useState<string | null>(null);
    const [height, setHeight] = useState(240);
    const live = useRef({ mode, accepted: [] as ReadonlyArray<DisplayMode>, initialized: false, timer: undefined as ReturnType<typeof setTimeout> | undefined });

    const post = (message: unknown): void => frame.current?.contentWindow?.postMessage(message, "*");

    useEffect(() =>
    {
        if (resource !== null)
        {
            return;
        }

        let alive = true;

        void readResource(widget.appId, widget.resourceUri, host.sessionId).then((got) =>
        {
            host.resources.set(toolUseId, got);

            if (alive)
            {
                setResource(got);
            }
        });

        return () =>
        {
            alive = false;
        };
    }, [host, resource, toolUseId, widget.appId, widget.resourceUri]);

    useEffect(() =>
    {
        if (resource === null || !resource.ok)
        {
            return;
        }

        const theme = document.documentElement.classList.contains("dark") ? "dark" : "light";
        const state = host.states.has(toolUseId) ? host.states.get(toolUseId) : widget.state;
        const globals = openAiGlobals({ input: widget.input, result: resultWith(widget.result, resource.value.grant), state, theme, displayMode: live.current.mode, maxHeight: INLINE_MAX, locale: LOCALE });

        setDoc(widgetDocument(resource.value.html, cspOf(resource.value.meta), globals));
    }, [host, resource, toolUseId, widget]);

    useEffect(() =>
    {
        live.current.mode = mode;
        post(setGlobals({ displayMode: mode }));

        if (live.current.initialized)
        {
            post(contextChanged({ displayMode: mode }));
        }
    }, [mode]);

    useEffect(() =>
    {
        if (resource === null || !resource.ok)
        {
            return;
        }

        const grant = resource.value.grant;
        const state = live.current;
        const answer = async <T,>(id: string | number, work: Promise<Outcome<T>>, shape: (value: T) => unknown): Promise<void> =>
        {
            const got = await work;

            post(got.ok ? reply(id, shape(got.value)) : failure(id, -32000, got.error));
        };

        const handle = async (action: HostAction): Promise<void> =>
        {
            switch (action.kind)
            {
                case "initialize":
                    state.accepted = action.displayModes;
                    post(reply(action.id, initializeResult({
                        toolUseId,
                        tool: { name: widget.tool },
                        theme: document.documentElement.classList.contains("dark") ? "dark" : "light",
                        displayMode: state.mode,
                        maxHeight: INLINE_MAX,
                        locale: LOCALE,
                        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                    })));

                    return;
                case "initialized":
                    state.initialized = true;
                    post(toolInput(widget.input));
                    post(toolResult(resultWith(widget.result, grant)));

                    return;
                case "ping":
                    post(reply(action.id, {}));

                    return;
                case "call-tool":
                    return answer(action.id, callTool(widget.appId, action.name, action.arguments, host.sessionId), (value) => value);
                case "read-resource":
                    return answer(action.id, readResource(widget.appId, action.uri, host.sessionId), (read) => ({
                        contents: [{ uri: action.uri, mimeType: read.mimeType ?? "text/html", text: read.html, ...(read.meta === undefined ? {} : { _meta: read.meta }) }],
                    }));
                case "send-message":
                    return answer(action.id, widgetRequest(host.sessionId, toolUseId, { action: "message", text: action.text }), () => ({}));
                case "model-context":
                    return answer(action.id, widgetRequest(host.sessionId, toolUseId, { action: "context", text: action.text }), () => ({}));
                case "display-mode":
                {
                    const next = nextMode(action.mode, state.accepted, state.mode);

                    post(reply(action.id, { mode: next }));
                    host.setMode(toolUseId, next);

                    return;
                }
                case "open-link":
                    window.open(action.url, "_blank", "noopener,noreferrer");
                    post(reply(action.id, {}));

                    return;
                case "set-state":
                    host.states.set(toolUseId, action.state);
                    clearTimeout(state.timer);
                    state.timer = setTimeout(() => void widgetRequest(host.sessionId, toolUseId, { action: "state", state: action.state }), 250);

                    return;
                case "close":
                    host.setMode(toolUseId, "inline");

                    if (action.id !== undefined)
                    {
                        post(reply(action.id, {}));
                    }

                    return;
                case "size":
                    if (action.height !== undefined)
                    {
                        setHeight(Math.min(INLINE_MAX, Math.max(INLINE_MIN, Math.ceil(action.height))));
                    }

                    return;
                case "log":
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

        const listener = (event: MessageEvent): void =>
        {
            const target = frame.current?.contentWindow;
            const action = target === null || target === undefined || event.source !== target ? undefined : readAction(event.data);

            if (action !== undefined)
            {
                void handle(action);
            }
        };

        window.addEventListener("message", listener);

        return () => window.removeEventListener("message", listener);
    }, [host, resource, toolUseId, widget]);

    if (resource !== null && !resource.ok)
    {
        return <p className="text-[length:var(--ui-text-xs)] text-destructive">{WIDGET_LABELS.failed} {resource.error}</p>;
    }

    if (doc === null)
    {
        return <div className="flex h-40 items-center justify-center rounded-lg border border-border bg-muted/40 text-[length:var(--ui-text-xs)] text-muted-foreground">{WIDGET_LABELS.loading}</div>;
    }

    return (
        <iframe
            ref={frame}
            title={resource?.ok === true ? resource.value.name ?? widget.tool : widget.tool}
            srcDoc={doc}
            sandbox="allow-scripts allow-forms"
            className={mode === "inline" ? "w-full rounded-lg border border-border bg-card" : "min-h-0 w-full flex-1 bg-card"}
            style={mode === "inline" ? { height } : undefined}
        />
    );
}

/** 크게 본 화면과 작은 창의 틀. 둘 사이를 오가도 같은 요소라 iframe 이 다시 뜨지 않는다 */
function Overlay({ host, toolUseId, mode, name, children }: { readonly host: WidgetHost; readonly toolUseId: string; readonly mode: DisplayMode; readonly name: string; readonly children: React.ReactNode })
{
    const other: DisplayMode = mode === "fullscreen" ? "pip" : "fullscreen";

    return (
        <div
            data-slot="app-widget-overlay"
            data-mode={mode}
            className={mode === "fullscreen"
                ? "pointer-events-auto absolute inset-0 flex flex-col bg-background"
                : "pointer-events-auto absolute right-4 bottom-4 flex h-80 w-96 flex-col overflow-hidden rounded-lg border border-border bg-card shadow-lg"}
        >
            <div className="flex h-10 shrink-0 items-center gap-2 border-b border-border px-3 text-[length:var(--ui-text-sm)]">
                <span className="truncate font-medium">{name}</span>
                <Button variant="ghost" size="xs" className="ml-auto" onClick={() => host.setMode(toolUseId, other)}>
                    {other === "pip" ? WIDGET_LABELS.toPip : WIDGET_LABELS.toFullscreen}
                </Button>
                <Button variant="ghost" size="icon-xs" aria-label={WIDGET_LABELS.close} onClick={() => host.setMode(toolUseId, "inline")}>
                    <X aria-hidden />
                </Button>
            </div>
            {children}
        </div>
    );
}

export function AppWidget({ toolUseId, widget }: { readonly toolUseId: string; readonly widget: CallWidget })
{
    const host = use(WidgetHostContext);

    if (host === null)
    {
        return null;
    }

    const mode = host.modeOf(toolUseId);
    const frame = <WidgetFrame key={toolUseId} host={host} toolUseId={toolUseId} widget={widget} mode={mode} />;
    const cached = host.resources.get(toolUseId);
    const name = cached?.ok === true ? cached.value.name ?? widget.tool : widget.tool;

    if (mode === "inline")
    {
        return <div data-slot="app-widget" data-flavor={widget.flavor} data-mode={mode}>{frame}</div>;
    }

    return (
        <div data-slot="app-widget" data-flavor={widget.flavor} data-mode={mode} className="flex items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2 text-[length:var(--ui-text-xs)] text-muted-foreground">
            <span>{name} · {WIDGET_LABELS.away[mode]}</span>
            <Button variant="link" size="xs" className="ml-auto" onClick={() => host.setMode(toolUseId, "inline")}>{WIDGET_LABELS.backHere}</Button>
            {host.overlay === null ? null : createPortal(<Overlay host={host} toolUseId={toolUseId} mode={mode} name={name}>{frame}</Overlay>, host.overlay)}
        </div>
    );
}
