"use client";

import { use, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import {
    acceptedModes,
    cspOf,
    failure,
    initializeResult,
    nextMode,
    openAiGlobals,
    readAction,
    reply,
    SESSION_META,
    switchModes,
    teardown,
    toolInput,
    toolResult,
    type DisplayMode,
    type HostAction,
} from "@os-playground/apps";
import type { CallWidget } from "@os-playground/session";
import { Button } from "@os-playground/ui/components/button";
import { X } from "@os-playground/ui/icons";

import { callTool, readResource, widgetRequest, type Outcome, type SessionGrant, type WidgetResource } from "@/lib/appsApi";

import { frameUpdates, type FrameSnapshot } from "./frameSync";
import { WIDGET_LABELS } from "./labels";
import { widgetDocument } from "./openaiShim";
import { WidgetHostContext, type WidgetHost } from "./WidgetStage";

/**
 * 앱의 화면 하나. 도구의 답에 붙은 화면 틀을 iframe 에 띄우고, 화면이 보낸 JSON-RPC 를 호스트의 일로 옮긴다.
 *
 * ⚠ **iframe 은 `sandbox="allow-scripts allow-forms"` 의 `srcdoc` 이다.** 출처가 따로(opaque) 서서 창의 쿠키와 API 를 쓰지 못하고,
 *    화면이 할 수 있는 일은 이 다리를 지난다. MCP Apps 명세의 이중 iframe(샌드박스 프록시)은 v0 에 두지 않았다(`docs/findings.md`).
 * ⚠ **문서(`srcdoc`)는 iframe 하나에 한 번만 짓는다.** 새 사건이 오면 대화를 다시 접어 `widget` 이 새 객체가 되는데, 그때마다
 *    문서를 다시 지으면 iframe 이 다시 떠서 포커스와 화면 안의 상태를 잃는다. 바뀐 테마 · 표시 방식 · 화면 상태는
 *    `openai/set_globals` 와 `ui/notifications/host-context-changed` 로 보낸다(`frameSync.ts`).
 * ⚠ **다리는 하나다.** MCP Apps 화면의 메시지와 `window.openai` 흉내의 메시지를 같은 `readAction` 이 읽는다. 다리의 일은
 *    `useEffectEvent` 로 지금의 값을 읽어서, 사건이 와도 듣는 함수를 다시 걸지 않는다.
 * ⚠ 도구 답의 `_meta["os-playground/session"]` 에 그 세션을 읽는 열쇠를 더해 화면에 준다(MCP Apps 의 tool-result 와
 *    `window.openai.toolResponseMetadata` 둘 다). 화면이 부른 도구에는 서버가 같은 열쇠를 싣는다.
 * ⚠ 호스트는 화면이 `ui/notifications/initialized` 를 보내기 전에는 MCP Apps 알림을 보내지 않는다(명세). 초기화는 iframe 하나의
 *    일이라, 화면이 `ui/initialize` 를 다시 보내면 처음부터 다시 센다. `window.openai` 흉내는 문서에 처음 값을 싣고 시작하므로
 *    그 알림을 기다리지 않는다.
 * ⚠ 화면을 내릴 때(대화와 크게 보기 사이를 옮기거나 세션을 떠날 때) `ui/resource-teardown` 을 보내고 답은 기다리지 않는다.
 * ⚠ 화면 상태는 250ms 모아 한 번 저장한다. ChatGPT 문서가 상호작용마다 부르라고 해서 자주 온다.
 */
const INLINE_MAX = 560;

const INLINE_MIN = 96;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const themeNow = (): "light" | "dark" => (document.documentElement.classList.contains("dark") ? "dark" : "light");

const watchTheme = (changed: () => void): (() => void) =>
{
    const observer = new MutationObserver(changed);

    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

    return () => observer.disconnect();
};

/** 창의 테마. `<html>` 의 `dark` 가 바뀌면 다시 그린다. 서버에서는 창의 기본값(어둡게)이다 */
const useTheme = (): "light" | "dark" => useSyncExternalStore(watchTheme, themeNow, () => "dark");

/** 화면에 알릴 말과 글의 지역. 브라우저의 것을 쓴다 */
const localeNow = (): string => navigator.language === "" ? "ko-KR" : navigator.language;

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

/** iframe 하나의 값. 화면을 다시 띄우면(다른 자리로 옮기면) 새로 선다 */
interface Live
{
    /** 화면이 `ui/initialize` 에서 받는다고 적은 표시 방식 */
    initModes?: ReadonlyArray<DisplayMode>;
    initialized: boolean;
    /** 화면이 지금 아는 값. 문서를 지을 때 처음 정하고, 바뀐 값을 보낼 때마다 고친다 */
    shown?: FrameSnapshot;
    timer?: ReturnType<typeof setTimeout>;
}

function WidgetFrame({ host, toolUseId, widget, mode }: FrameProps)
{
    const frame = useRef<HTMLIFrameElement>(null);
    const live = useRef<Live>({ initialized: false });
    const [resource, setResource] = useState(() => host.resources.get(toolUseId) ?? null);
    const [doc, setDoc] = useState<string | null>(null);
    const [height, setHeight] = useState(240);
    const theme = useTheme();
    const state = host.states.has(toolUseId) ? host.states.get(toolUseId) : widget.state;
    const { resources, sessionId, declare } = host;

    const post = (message: unknown): void => frame.current?.contentWindow?.postMessage(message, "*");

    useEffect(() =>
    {
        if (resource !== null)
        {
            return;
        }

        let alive = true;

        void readResource(widget.appId, widget.resourceUri, sessionId).then((got) =>
        {
            resources.set(toolUseId, got);

            if (alive)
            {
                setResource(got);
            }
        });

        return () =>
        {
            alive = false;
        };
    }, [resources, sessionId, resource, toolUseId, widget.appId, widget.resourceUri]);

    useEffect(() =>
    {
        if (resource !== null && resource.ok)
        {
            declare(toolUseId, acceptedModes(live.current.initModes, resource.value.meta));
        }
    }, [declare, resource, toolUseId]);

    const build = useEffectEvent((got: WidgetResource): string =>
    {
        const globals = openAiGlobals({ input: widget.input, result: resultWith(widget.result, got.grant), state, theme, displayMode: mode, maxHeight: INLINE_MAX, locale: localeNow() });

        live.current.shown = { theme, displayMode: mode, state };

        return widgetDocument(got.html, cspOf(got.meta), globals);
    });

    // ⚠ 화면 틀이 오면 문서를 한 번 짓는다. 그 뒤로는 `resource` 가 바뀌지 않으므로 다시 짓지 않는다
    useEffect(() =>
    {
        if (resource !== null && resource.ok && live.current.shown === undefined)
        {
            setDoc(build(resource.value));
        }
    }, [resource]);

    const sync = useEffectEvent((): void =>
    {
        const shown = live.current.shown;
        const next: FrameSnapshot = { theme, displayMode: mode, state };

        if (shown === undefined)
        {
            return;
        }

        for (const message of frameUpdates(shown, next, live.current.initialized))
        {
            post(message);
        }

        live.current.shown = next;
    });

    useEffect(() => sync(), [theme, mode, state]);

    const handle = useEffectEvent(async (action: HostAction, got: WidgetResource): Promise<void> =>
    {
        const now = live.current;
        const answer = async <T,>(id: string | number, work: Promise<Outcome<T>>, shape: (value: T) => unknown): Promise<void> =>
        {
            const result = await work;

            post(result.ok ? reply(id, shape(result.value)) : failure(id, -32000, result.error));
        };

        switch (action.kind)
        {
            case "initialize":
                now.initModes = action.displayModes;
                now.initialized = false;
                declare(toolUseId, acceptedModes(action.displayModes, got.meta));
                post(reply(action.id, initializeResult({
                    toolUseId,
                    tool: { name: widget.tool },
                    theme,
                    displayMode: mode,
                    maxHeight: INLINE_MAX,
                    locale: localeNow(),
                    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                })));

                return;
            case "initialized":
                now.initialized = true;
                post(toolInput(widget.input));
                post(toolResult(resultWith(widget.result, got.grant)));

                return;
            case "ping":
                post(reply(action.id, {}));

                return;
            case "call-tool":
                return answer(action.id, callTool(widget.appId, action.name, action.arguments, sessionId), (value) => value);
            case "read-resource":
                return answer(action.id, readResource(widget.appId, action.uri, sessionId), (read) => ({
                    contents: [{ uri: action.uri, mimeType: read.mimeType ?? "text/html", text: read.html, ...(read.meta === undefined ? {} : { _meta: read.meta }) }],
                }));
            case "send-message":
                return answer(action.id, widgetRequest(sessionId, toolUseId, { action: "message", text: action.text }), () => ({}));
            case "model-context":
                return answer(action.id, widgetRequest(sessionId, toolUseId, { action: "context", text: action.text }), () => ({}));
            case "display-mode":
            {
                const next = nextMode(action.mode, acceptedModes(now.initModes, got.meta), mode);

                post(reply(action.id, { mode: next }));
                host.setMode(toolUseId, next);

                return;
            }
            case "open-link":
                window.open(action.url, "_blank", "noopener,noreferrer");
                post(reply(action.id, {}));

                return;
            case "set-state":
                // ⚠ 화면이 저장한 값은 화면이 이미 안다. 장부를 돌아온 같은 값을 다시 알리지 않게 `shown` 도 고친다
                host.states.set(toolUseId, action.state);
                now.shown = now.shown === undefined ? undefined : { ...now.shown, state: action.state };
                clearTimeout(now.timer);
                now.timer = setTimeout(() => void widgetRequest(sessionId, toolUseId, { action: "state", state: action.state }), 250);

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
    });

    useEffect(() =>
    {
        if (resource === null || !resource.ok)
        {
            return;
        }

        const got = resource.value;
        const listener = (event: MessageEvent): void =>
        {
            const target = frame.current?.contentWindow;
            const action = target === null || target === undefined || event.source !== target ? undefined : readAction(event.data);

            if (action !== undefined)
            {
                void handle(action, got);
            }
        };

        window.addEventListener("message", listener);

        return () => window.removeEventListener("message", listener);
    }, [resource]);

    // ⚠ 요소를 지우기 전에 부르도록 레이아웃 효과의 정리에서 보낸다. 그때는 iframe 이 아직 문서에 있다
    useLayoutEffect(() => () => frame.current?.contentWindow?.postMessage(teardown(`teardown:${toolUseId}`), "*"), [toolUseId]);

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
    // ⚠ 화면이 받는다고 적은 방식만 단추로 세운다(MCP Apps 명세의 MUST NOT). 대화로 돌리는 「닫기」는 늘 선다
    const others = switchModes(host.acceptedOf(toolUseId), mode);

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
                <span className="ml-auto" />
                {others.map((other) => (
                    <Button key={other} variant="ghost" size="xs" onClick={() => host.setMode(toolUseId, other)}>
                        {other === "pip" ? WIDGET_LABELS.toPip : WIDGET_LABELS.toFullscreen}
                    </Button>
                ))}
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
