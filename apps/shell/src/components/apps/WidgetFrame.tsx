"use client";

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

import { acceptedModes, commentMode, cspOf, displayModeOf, navigate, openAiGlobals, readAction, resourceReady, SANDBOX_PROXY_READY, SESSION_META, showPins, teardown, VIEW_SANDBOX, WIDGET_SESSION_META, type WidgetPlace } from "@os-playground/apps";
import type { CallWidget } from "@os-playground/session";

import { readResource, type SessionGrant, type WidgetResource } from "@/lib/appsApi";

import { WidgetConnection } from "./WidgetConnection";
import { targetDepth } from "./frameHistory";
import { frameUpdates, type FrameSnapshot } from "./frameSync";
import { WIDGET_LABELS } from "./labels";
import { widgetDocument } from "./openaiShim";
import { INLINE_MAX, runAction, type FrameVariant, type Live } from "./widgetActions";
import type { WidgetHost } from "./WidgetStage";

/**
 * 앱의 화면 하나. 서버가 지은 샌드박스 프록시(다른 출처)를 iframe 으로 열고, 프록시가 준비되면 화면의 HTML 을 한 번 넘긴다.
 *
 * ⚠ **셸과 화면은 출처가 다르다(7b).** 프록시는 `<이름>.sandbox.localhost` 에서 서버가 CSP 헤더와 함께 내고, 화면은 그 안쪽 iframe 에서
 *    `allow-same-origin` 으로 제 출처의 저장소를 쓴다. 셸은 그 출처에서 온 메시지만 듣고 그 출처로만 보낸다
 *    (`docs/decisions/2026-11-05-화면은-앱마다-다른-하위-도메인의-샌드박스-프록시에-선다.md`).
 * ⚠ **문서는 iframe 하나에 한 번만 짓고 한 번만 넘긴다.** 새 이벤트가 오면 대화를 다시 접어 `widget` 이 새 객체가 되는데, 그때마다
 *    문서를 다시 지으면 화면이 다시 떠서 포커스와 화면 안의 상태를 잃는다. 바뀐 값은 `frameSync.ts` 의 메시지로 보낸다.
 * ⚠ **다리는 하나다.** MCP Apps 화면의 메시지와 `window.openai` 흉내의 메시지를 같은 `readAction` 이 읽고 `runAction` 이 처리한다.
 *    다리의 일은 `useEffectEvent` 로 지금의 값을 읽어서, 이벤트가 와도 듣는 함수를 다시 걸지 않는다.
 * ⚠ 도구 답의 `_meta["os-playground/session"]` 에 그 세션을 읽는 키를 더해 화면에 준다(MCP Apps 의 tool-result 와
 *    `window.openai.toolResponseMetadata` 둘 다). 화면이 호출한 도구에는 서버가 같은 키를 담는다.
 * ⚠ 호스트는 화면이 `ui/notifications/initialized` 를 보내기 전에는 MCP Apps 알림을 보내지 않는다(명세). `window.openai` 흉내는
 *    문서에 처음 값을 담고 시작하므로 그 알림을 기다리지 않는다.
 * ⚠ 화면을 내릴 때(세션을 떠날 때) `ui/resource-teardown` 을 보내고 답은 기다리지 않는다. 대화 · 사이드 패널 · 크게 보기 · 작은 패널 사이를 옮겨도
 *    같은 iframe 이라 내리지 않는다(2026-11-11, `AppWidget.tsx`).
 * ⚠ **화면 하나(마운트)마다 번호를 짓는다(`openai/widgetSessionId`).** 문서를 지을 때 한 번 짓고, 그 화면에 가는 도구 결과의 `_meta` 에만 담는다.
 *    모델에는 가지 않는다. 다른 위치로 옮겨도 같은 화면이라 같은 번호다.
 * ⚠ 도구가 연결이나 더 넓은 범위를 청했으면(securitySchemes · `mcp/www_authenticate` · 401 · 403) 화면 아래에 그 세션이 로드하는 연결의 상태와 맺는
 *    화면으로 가는 링크(`WidgetConnection`)를 세운다. 화면 안에서는 연결하지 않는다. 지켜지지 않는 앱이면 아무것도 그리지 않는다.
 */
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const themeNow = (): "light" | "dark" => (document.documentElement.classList.contains("dark") ? "dark" : "light");

const watchTheme = (changed: () => void): (() => void) =>
{
    const observer = new MutationObserver(changed);

    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

    return () => observer.disconnect();
};

/** 셸의 테마. `<html>` 의 `dark` 가 바뀌면 다시 그린다. 서버에서는 셸의 기본값(어둡게)이다 */
const useTheme = (): "light" | "dark" => useSyncExternalStore(watchTheme, themeNow, () => "dark");

/** 화면에 알릴 말과 텍스트의 지역. 브라우저의 것을 쓴다 */
const localeNow = (): string => navigator.language === "" ? "ko-KR" : navigator.language;

/** 도구의 답에 그 세션을 읽는 키와 화면 번호를 더한다. 답을 기다리는 화면이면 `undefined` 다 */
const resultWith = (widget: CallWidget, grant: SessionGrant | undefined, widgetSessionId: string | undefined): Record<string, unknown> | undefined =>
{
    if (widget.pending === true)
    {
        return undefined;
    }

    const base = isRecord(widget.result) ? widget.result : {};
    const meta = {
        ...(isRecord(base._meta) ? base._meta : {}),
        ...(grant === undefined ? {} : { [SESSION_META]: grant }),
        ...(widgetSessionId === undefined ? {} : { [WIDGET_SESSION_META]: widgetSessionId }),
    };

    return Object.keys(meta).length === 0 ? base : { ...base, _meta: meta };
};

export interface FrameProps
{
    readonly host: WidgetHost;
    readonly toolUseId: string;
    readonly widget: CallWidget;
    /** 화면이 선 위치. 앱에게는 그 위치의 표시 방식으로 알린다 */
    readonly place: WidgetPlace;
    /** 모델이 아직 넣은 값을 쓰는 중이다 */
    readonly inputPartial: boolean;
    readonly variant: FrameVariant;
}

export function WidgetFrame({ host, toolUseId, widget, place, inputPartial, variant }: FrameProps)
{
    const uri = variant.kind === "modal" ? variant.uri : widget.resourceUri;
    const cacheKey = variant.kind === "modal" ? `${toolUseId} ${uri}` : toolUseId;
    const frame = useRef<HTMLIFrameElement>(null);
    const live = useRef<Live>({ initialized: false, delivered: false, calls: new Map() });
    const [resource, setResource] = useState(() => host.resources.get(cacheKey) ?? null);
    const [doc, setDoc] = useState<string | null>(null);
    const [height, setHeight] = useState(240);
    const theme = useTheme();
    const state = host.states.has(toolUseId) ? host.states.get(toolUseId) : widget.state;
    const { resources, sessionId, declare } = host;
    // ⚠ 층에 뜬 화면(사이드 패널 · 크게 보기 · 작은 패널)은 층에서 받은 높이를, 대화 안과 모달의 화면은 대화 안의 끝 높이를 `maxHeight` 로 받는다.
    //    사이드 패널의 화면은 사이드 패널의 너비도 받는다
    const mode = displayModeOf(place);
    const maxHeight = variant.kind === "main" && place !== "inline" ? host.frameHeightOf(toolUseId) ?? INLINE_MAX : INLINE_MAX;
    const width = variant.kind === "main" && place === "panel" ? host.panelRect?.width : undefined;

    const snapshotOf = (got: WidgetResource): FrameSnapshot =>
    {
        const result = resultWith(widget, got.grant, live.current.widgetSessionId);

        return { theme, place: variant.kind === "main" ? place : "inline", maxHeight, ...(width === undefined ? {} : { width }), state, input: widget.input, inputPartial, ...(result === undefined ? {} : { result }), ...(widget.cancelled === undefined ? {} : { cancelled: widget.cancelled }) };
    };

    const post = (message: unknown): void =>
    {
        const origin = resource?.ok === true ? resource.value.sandbox.origin : undefined;

        if (origin !== undefined)
        {
            frame.current?.contentWindow?.postMessage(message, origin);
        }
    };

    useEffect(() =>
    {
        if (resource !== null)
        {
            return;
        }

        let alive = true;

        void readResource(widget.appId, uri, sessionId).then((got) =>
        {
            resources.set(cacheKey, got);

            if (alive)
            {
                setResource(got);
            }
        });

        return () =>
        {
            alive = false;
        };
    }, [resources, sessionId, resource, cacheKey, widget.appId, uri]);

    useEffect(() =>
    {
        if (resource !== null && resource.ok && variant.kind === "main")
        {
            declare(toolUseId, acceptedModes(live.current.initModes, resource.value.meta));
        }
    }, [declare, resource, toolUseId, variant.kind]);

    const build = useEffectEvent((got: WidgetResource): string =>
    {
        live.current.widgetSessionId ??= `ws_${crypto.randomUUID()}`;

        const snapshot = snapshotOf(got);
        const globals = openAiGlobals({ input: snapshot.input, result: snapshot.result ?? {}, state, theme, displayMode: mode, maxHeight, locale: localeNow() });
        const view = variant.kind === "modal" ? { view: { mode: "modal", ...(variant.params === undefined ? {} : { params: variant.params }) } } : {};

        live.current.shown = snapshot;

        // ⚠ CSP 는 프록시 문서의 HTTP 헤더가 이미 걸었다. 문서 안의 meta CSP 는 같은 규칙을 한 번 더 건다
        return widgetDocument(got.html, cspOf(got.meta), { ...globals, ...view });
    });

    // ⚠ 화면 프레임이 오면 문서를 한 번 짓는다. 그 뒤로는 `resource` 가 바뀌지 않으므로 다시 짓지 않는다.
    //    층에 뜬 화면은 층이 높이를 측정한 뒤에 짓는다. 먼저 지으면 처음 값의 `maxHeight` 가 틀리고, 고친 값은 흉내가 서기 전에 보내져 사라진다
    const measured = variant.kind !== "main" || place === "inline" || host.frameHeightOf(toolUseId) !== undefined;

    useEffect(() =>
    {
        if (resource !== null && resource.ok && measured && live.current.shown === undefined)
        {
            setDoc(build(resource.value));
        }
    }, [resource, measured]);

    const sync = useEffectEvent((): void =>
    {
        const shown = live.current.shown;

        if (shown === undefined || resource === null || !resource.ok)
        {
            return;
        }

        const next = snapshotOf(resource.value);

        for (const message of frameUpdates(shown, next, live.current.initialized))
        {
            post(message);
        }

        live.current.shown = next;
    });

    useEffect(() => sync(), [theme, place, maxHeight, width, state, widget, inputPartial]);

    // ⚠ 화면 댓글(2a)의 모드와 핀은 모달에 보내지 않는다. 댓글 스크립트가 준비된 뒤에만 보내고, 준비되면 그때 다시 보낸다
    // ⚠ 핀은 앱의 스크립트도 읽으므로 사람이 댓글 모드를 켠 동안만 보낸다(보안 리뷰 2026-11-09). 끄면 빈 목록을 보내 핀을 없앤다
    const comments = variant.kind === "main" ? host.comments : undefined;
    const commenting = comments?.modeOf(toolUseId) === true;
    const pins = commenting ? comments?.pinsFor(toolUseId) ?? [] : [];
    const pinsKey = JSON.stringify(pins);
    const pushComments = useEffectEvent((): void =>
    {
        if (comments === undefined || live.current.commentsReady !== true)
        {
            return;
        }

        post(commentMode(commenting, live.current.selfAnchoring === true));
        post(showPins(pins));
    });

    useEffect(() => pushComments(), [commenting, pinsKey]);

    const handle = useEffectEvent(async (data: unknown, got: WidgetResource): Promise<void> =>
    {
        if (isRecord(data) && data.method === SANDBOX_PROXY_READY)
        {
            // ⚠ 프록시가 다시 준비됐다고 해도 HTML 은 한 번만 넘긴다. 화면이 제 프록시를 다시 열어 문서를 바꿔 넣지 못한다
            if (!live.current.delivered && doc !== null)
            {
                live.current.delivered = true;
                // ⚠ 문서는 넘길 때의 값으로 다시 짓는다. 지은 뒤 넘기기 전에 온 값(도구의 답 등)은 안쪽 문서가 아직 없어 메시지로 보내도 사라진다
                //    (2026-11-10, 테이프로 도구를 진짜로 실행하자 목록 화면이 답 없이 섰다)
                post(resourceReady(build(got), got.sandbox.permissions));
            }

            return;
        }

        const action = readAction(data);

        if (action !== undefined)
        {
            await runAction(action, {
                post,
                live: live.current,
                host,
                toolUseId,
                widget,
                got,
                place,
                maxHeight,
                ...(width === undefined ? {} : { width }),
                theme,
                locale: localeNow(),
                variant,
                snapshot: () => live.current.shown ?? snapshotOf(got),
                setHeight,
                pushComments,
            });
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

            if (target !== null && target !== undefined && event.source === target && event.origin === got.sandbox.origin)
            {
                void handle(event.data, got);
            }
        };

        window.addEventListener("message", listener);

        return () => window.removeEventListener("message", listener);
    }, [resource]);

    // ⚠ 셸의 기록이 움직이면(「뒤로」 버튼 · 브라우저의 뒤로 · 앞으로) 그 항목의 깊이로 화면을 옮긴다(`frameHistory.ts`)
    const followHistory = useEffectEvent((state: unknown): void =>
    {
        const target = targetDepth(state, toolUseId);

        if (target !== (live.current.depth ?? 0))
        {
            live.current.depth = target;
            host.setDepth(toolUseId, target);
            post(navigate(target));
        }
    });

    useEffect(() =>
    {
        if (variant.kind !== "main")
        {
            return;
        }

        const listener = (event: PopStateEvent): void => followHistory(event.state);

        window.addEventListener("popstate", listener);

        return () => window.removeEventListener("popstate", listener);
    }, [variant.kind]);

    // ⚠ 요소를 삭제 전에 호출하도록 레이아웃 효과의 정리에서 보낸다. 그때는 iframe 이 아직 문서에 있다. 실행되는 도구 호출도 끊는다
    useLayoutEffect(() =>
    {
        const current = live.current;
        const origin = resource?.ok === true ? resource.value.sandbox.origin : undefined;

        return () =>
        {
            current.calls.forEach((controller) => controller.abort());

            if (origin !== undefined)
            {
                frame.current?.contentWindow?.postMessage(teardown(`teardown:${toolUseId}`), origin);
            }
        };
    }, [toolUseId, resource]);

    if (resource !== null && !resource.ok)
    {
        // ⚠ OAuth 로 지켜지는 앱이면 그 위치에 연결 상태와 연결을 맺는 화면으로 가는 링크를 세운다. 화면 안에서는 연결하지 않는다.
        //    지켜지지 않는 앱이면 `WidgetConnection` 이 아무것도 그리지 않는다
        return (
            <div className="flex flex-col gap-2">
                <p className="text-[length:var(--ui-text-xs)] text-destructive">{WIDGET_LABELS.failed} {resource.error}</p>
                <WidgetConnection appId={widget.appId} sessionId={sessionId} />
            </div>
        );
    }

    if (doc === null || resource === null)
    {
        return <div className="flex h-40 items-center justify-center rounded-lg border border-border bg-muted/40 text-[length:var(--ui-text-xs)] text-muted-foreground">{WIDGET_LABELS.loading}</div>;
    }

    const sandbox = resource.value.sandbox;
    // ⚠ 화면이 테두리를 마다하면(`prefersBorder: false`) 테두리와 바탕을 두지 않는다. 적지 않았으면 셸이 테두리를 둔다
    const framed = sandbox.prefersBorder !== false;

    const frameElement = (
        <iframe
            ref={frame}
            title={resource.value.name ?? widget.tool}
            src={sandbox.url}
            sandbox={VIEW_SANDBOX}
            {...(sandbox.allow === "" ? {} : { allow: sandbox.allow })}
            data-border={framed ? "true" : "false"}
            className={place === "inline" && variant.kind === "main" ? (framed ? "w-full rounded-lg border border-border bg-card" : "w-full") : "min-h-0 w-full flex-1 bg-card"}
            style={place === "inline" && variant.kind === "main" ? { height } : undefined}
        />
    );

    if (!host.connectNeeded(toolUseId))
    {
        return frameElement;
    }

    return (
        <>
            {frameElement}
            <div data-slot="app-widget-connect" className="flex flex-wrap items-center gap-2 px-1 py-2">
                <WidgetConnection appId={widget.appId} sessionId={sessionId} />
            </div>
        </>
    );
}
