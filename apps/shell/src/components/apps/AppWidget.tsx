"use client";

import { use, useRef, type CSSProperties, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

import { displayModeOf, switchPlaces, type WidgetPlace } from "@os-playground/apps";
import type { CallWidget } from "@os-playground/session";
import { Button } from "@os-playground/ui/components/button";
import { X } from "@os-playground/ui/icons";

import { WIDGET_LABELS } from "./labels";
import { StageFrameArea } from "./StageParts";
import { INLINE_CLIP_STYLE, INLINE_SPACER_HEIGHT, INLINE_VIEW_STYLE, useInlineSlot } from "./useInlineSlot";
import { ShareWidget } from "./ShareWidget";
import { CommentLayer, CommentsToggle } from "./WidgetComments";
import { WidgetFrame } from "./WidgetFrame";
import { WidgetHostContext, type WidgetHost } from "./WidgetStage";

/** 작은 패널이 세션 칸의 오른쪽 · 아래 끝에서 떨어지는 거리(px). 예전의 `right-4 bottom-4` 와 같다 */
const PIP_GAP = 16;

const TO_PLACE: Readonly<Record<Exclude<WidgetPlace, "inline">, string>> = { panel: WIDGET_LABELS.toPanel, fullscreen: WIDGET_LABELS.toFullscreen, pip: WIDGET_LABELS.toPip };

/** 화면의 이름. 읽어 둔 프레임에 이름이 없으면 도구 이름이다 */
const nameOf = (host: WidgetHost, toolUseId: string, tool: string): string =>
{
    const cached = host.resources.get(toolUseId);

    return cached?.ok === true ? cached.value.name ?? tool : tool;
};

/**
 * 화면을 감싸는 프레임의 도구. 어느 위치에서나 같은 것이 선다: 화면 안에서 옮겼으면 「뒤로」, 사이드 패널 · 크게 보기에서 화면이 정한 「앱에서 열기」, 화면이 받는 다른 위치,
 * 댓글, 세션 안의 화면이면 「공유」(2026-11-10, 3a). 대화 안의 화면은 화면 위 한 줄에 같은 도구를 세운다(2026-11-10, 4단계).
 *
 * ⚠ 화면이 받는다고 적은 방식으로 알릴 위치만 버튼으로 세운다(MCP Apps 명세의 MUST NOT, `switchPlaces`).
 */
export function FrameTools({ host, toolUseId, place }: { readonly host: WidgetHost; readonly toolUseId: string; readonly place: WidgetPlace })
{
    const others = switchPlaces(host.acceptedOf(toolUseId), place, { panel: host.panelAvailable });
    const canGoBack = host.depthOf(toolUseId) > 0;
    // ⚠ 「앱에서 열기」는 앱이 fullscreen 으로 받는 위치(사이드 패널 · 크게 보기)에만 세운다. ChatGPT 의 setOpenInAppUrl 이 크게 볼 때의 주소다
    const openInApp = displayModeOf(place) === "fullscreen" ? host.openInAppOf(toolUseId) : undefined;

    return (
        <>
            {canGoBack ? <Button variant="ghost" size="xs" onClick={() => window.history.back()}>{WIDGET_LABELS.back}</Button> : null}
            {openInApp === undefined ? null : (
                <Button variant="ghost" size="xs" onClick={() => window.open(openInApp, "_blank", "noopener,noreferrer")}>{WIDGET_LABELS.openInApp}</Button>
            )}
            {others.map((other) => (
                <Button key={other} variant="ghost" size="xs" onClick={() => host.setPlace(toolUseId, other)}>{TO_PLACE[other]}</Button>
            ))}
            <CommentsToggle host={host} toolUseId={toolUseId} />
            {host.sessionId === undefined ? null : <ShareWidget sessionId={host.sessionId} toolUseId={toolUseId} />}
        </>
    );
}

/** 사이드 패널의 헤더에 서는 화면의 이름. 사이드 패널에 선 화면이 없으면 비운다 */
export function AppPanelTitle({ fallback }: { readonly fallback: string })
{
    const host = use(WidgetHostContext);
    const toolUseId = host?.panelWidget;

    return <>{host === null || toolUseId === undefined ? fallback : nameOf(host, toolUseId, fallback)}</>;
}

/** 사이드 패널의 헤더에 서는 프레임의 도구 */
export function AppPanelTools()
{
    const host = use(WidgetHostContext);
    const toolUseId = host?.panelWidget;

    return host === null || toolUseId === undefined ? null : <FrameTools host={host} toolUseId={toolUseId} place="panel" />;
}

/** 화면을 가두는 칸(바깥)의 위치. 대화 안이면 대화의 스크롤러가 보이는 사각형이고, 층에 떠 있으면 그 위치의 상자다 */
const clipStyle = (host: WidgetHost, place: WidgetPlace): CSSProperties =>
{
    if (place === "inline")
    {
        return INLINE_CLIP_STYLE;
    }

    if (place === "fullscreen")
    {
        return { paddingBottom: host.dockHeight };
    }

    if (place === "panel")
    {
        const rect = host.panelRect;

        return rect === undefined ? { visibility: "hidden", left: 0, top: 0, width: 0, height: 0 } : { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    }

    return { right: host.paneInsets.right + PIP_GAP, bottom: host.paneInsets.bottom + PIP_GAP };
};

// ⚠ 대화 안의 화면도 같은 층에 선다. 사이드 패널 · 크게 보기 · 작은 패널은 `z-10` 으로 그 위에 선다(층 안의 차례일 뿐 층 밖과는 겨루지 않는다).
//    대화 안의 가두는 칸은 누름을 받지 않고(화면만 받는다) 스크롤 막대를 숨긴 스크롤 칸이다(`useInlineSlot`)
const CLIP_CLASS: Readonly<Record<WidgetPlace, string>> = {
    inline: "pointer-events-none absolute overflow-x-hidden overflow-y-auto [overflow-anchor:none] [scrollbar-width:none]",
    fullscreen: "pointer-events-auto absolute inset-0 z-10 flex flex-col bg-background",
    panel: "pointer-events-auto absolute z-10 flex flex-col bg-background",
    pip: "pointer-events-auto absolute z-10 flex h-80 w-96 flex-col overflow-hidden rounded-lg border border-border bg-card shadow-lg",
};

type Status = "cancelled" | "pending" | "ready";

/** 화면 위의 헤더. 대화 안은 프레임의 도구 한 줄, 크게 보기 · 작은 패널은 이름 · 도구 · 닫기다. 사이드 패널은 제 헤더가 있어 비운다 */
function ViewHeader({ host, toolUseId, place, name, status }: { readonly host: WidgetHost; readonly toolUseId: string; readonly place: WidgetPlace; readonly name: string; readonly status: Status })
{
    if (place === "panel")
    {
        return null;
    }

    if (place === "inline")
    {
        return (
            // ⚠ 줄은 항상 서서 높이를 잡아 둔다. 답이 오기 전에는 버튼만 비워, 답이 와도 화면이 밀리지 않는다
            <div data-slot="app-widget-tools" role="toolbar" aria-label={WIDGET_LABELS.toolsOf(name)} className="flex h-[var(--control-height-xs)] shrink-0 items-center justify-end gap-1">
                {status === "ready" ? <FrameTools host={host} toolUseId={toolUseId} place={place} /> : null}
            </div>
        );
    }

    return (
        <div className="flex h-10 shrink-0 items-center gap-2 border-b border-border px-3 text-[length:var(--ui-text-sm)]">
            <span className="truncate font-medium">{name}</span>
            <span className="ml-auto" />
            <FrameTools host={host} toolUseId={toolUseId} place={place} />
            <Button variant="ghost" size="icon-xs" aria-label={WIDGET_LABELS.close} onClick={() => host.setPlace(toolUseId, "inline")}>
                <X aria-hidden />
            </Button>
        </div>
    );
}

/**
 * 층에 선 화면 하나. 어느 위치에서나 같은 요소들이다. 배치가 바뀌면 생김새와 위치만 바뀌고 iframe 은 그대로다.
 *
 * ⚠ 두 겹이다. 바깥(`clip`)은 층에 떠 있으면 그 위치의 상자(`app-widget-overlay`)이고, 대화 안이면 화면을 가두는 칸(`app-widget-clip`)이다.
 *    안(`view`)은 대화 안이면 화면(`app-widget`)으로 가두는 칸 안에서 빈 영역 위에 서고, 층에 떠 있으면 상자를 채운다(`app-widget-body`).
 *    대화에 남는 것은 빈 영역뿐이라 대화 안의 화면과 그 도구를 찾는 기준은 층의 `app-widget` 이다(e2e 의 `widgets`).
 * ⚠ 겹의 턴과 헤더(`ViewHeader`) · 몸의 차례를 바꾸지 않는다. 몸이 다른 위치로 옮겨 그려지면 iframe 이 다시 로드된다. 가두는 칸의 첫째 자식은
 *    칸을 굴려 둘 높이를 잡는 빈 막대(`app-widget-spacer`)이고 대화 안에서만 높이를 갖는다.
 */
function WidgetView({ host, toolUseId, widget, place, name, status, clip, view, children }: { readonly host: WidgetHost; readonly toolUseId: string; readonly widget: CallWidget; readonly place: WidgetPlace; readonly name: string; readonly status: Status; readonly clip: RefObject<HTMLDivElement | null>; readonly view: RefObject<HTMLDivElement | null>; readonly children: ReactNode })
{
    const inline = place === "inline";
    const marks = { "data-flavor": widget.flavor, "data-mode": place, "data-status": status, "data-tool-use-id": toolUseId };

    return (
        <div ref={clip} data-slot={inline ? "app-widget-clip" : "app-widget-overlay"} {...marks} style={clipStyle(host, place)} className={CLIP_CLASS[place]}>
            <div aria-hidden data-slot="app-widget-spacer" className="pointer-events-none absolute left-0 top-0 w-px" style={{ height: inline ? INLINE_SPACER_HEIGHT : 0 }} />
            <div
                ref={view}
                data-slot={inline ? "app-widget" : "app-widget-body"}
                {...marks}
                style={inline ? INLINE_VIEW_STYLE : undefined}
                className={inline ? "pointer-events-auto absolute flex flex-col gap-1" : "flex min-h-0 flex-1 flex-col"}
            >
                <ViewHeader host={host} toolUseId={toolUseId} place={place} name={name} status={status} />
                <div className={inline ? "relative" : "relative flex min-h-0 flex-1 flex-col"}>
                    <StageFrameArea toolUseId={toolUseId} place={place}>{children}</StageFrameArea>
                    <CommentLayer host={host} toolUseId={toolUseId} />
                </div>
            </div>
        </div>
    );
}

/**
 * 대화 안의 앱 화면 영역. 화면(`WidgetFrame`)은 어느 위치에서나 무대의 층(`host.overlay`)에 서고, 대화에는 그 영역만 남는다(2026-11-11).
 *
 * ⚠ **대화 안이면 대화에는 높이를 잡은 빈 영역만 둔다.** 층의 화면이 매 프레임 그 위치의 사각형 위로 옮겨지고 대화 칸 밖은 잘려 나가며,
 *    빈 영역의 높이는 화면(도구 줄 · iframe)의 높이를 따라간다. 화면 위의 휠과 화면 안의 `scrollIntoView` 는 가두는 칸을 거쳐 대화를 굴린다(`useInlineSlot`). 사이드 패널 · 크게 보기 · 작은 패널이면 그 위치에 「…에서 보는 중이에요」가 선다.
 * ⚠ **화면은 대화 · 사이드 패널 · 크게 보기 · 작은 패널 사이를 오가도 같은 요소라 iframe 이 다시 로드되지 않는다.** 그래서 React 의 나무에서 층으로 가는 길
 *    (`createPortal`)의 위치를 바꾸지 않는다. 대화 쪽의 첫째 자식(빈 영역 · 알림)만 위치에 따라 바뀌고 둘째가 항상 층으로 가는 길이다.
 * ⚠ 화면을 감싸는 프레임의 도구(`FrameTools`)는 하나다. 대화 안은 화면 위 한 줄(`app-widget-tools`)에, 크게 보기 · 작은 패널은 층의 헤더에, 사이드 패널은
 *    사이드 패널의 헤더에 세운다. 댓글 층(`CommentLayer`)은 어느 위치에서나 화면에 겹친다.
 * ⚠ 크게 보기는 콘텐츠 칸 전체(대화 칸에서 오른쪽 사이드 패널까지)를 덮고, 떠오른 입력칸의 높이만큼 아래를 비운다. 작은 패널은 대화 칸의
 *    오른쪽 아래에, 사이드 패널의 화면은 사이드 패널의 빈 영역(`StagePanelSlot`)이 측정한 사각형 위에 선다(`WidgetStage.tsx`).
 * ⚠ 답을 기다리는 화면(`widget.pending`)도 같은 위치에 선다. 답이 오면 같은 iframe 에 `tool-result` 를 보낸다(7b).
 */
export function AppWidget({ toolUseId, widget, inputPartial }: { readonly toolUseId: string; readonly widget: CallWidget; readonly inputPartial: boolean })
{
    const host = use(WidgetHostContext);
    const slot = useRef<HTMLDivElement>(null);
    const clip = useRef<HTMLDivElement>(null);
    const view = useRef<HTMLDivElement>(null);
    const place = host?.placeOf(toolUseId) ?? "inline";

    useInlineSlot(slot, clip, view, host?.overlay ?? null, place === "inline");

    if (host === null)
    {
        return null;
    }

    const name = nameOf(host, toolUseId, widget.tool);
    const status: Status = widget.cancelled !== undefined ? "cancelled" : widget.pending === true ? "pending" : "ready";

    return (
        <div data-slot="app-widget-slot" data-mode={place} data-tool-use-id={toolUseId}>
            {place === "inline"
                ? <div key="slot" ref={slot} data-slot="app-widget-placeholder" />
                : (
                    <div key="away" className="flex items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2 text-[length:var(--ui-text-xs)] text-muted-foreground">
                        <span>{name} · {WIDGET_LABELS.away[place]}</span>
                        <Button variant="link" size="xs" className="ml-auto" onClick={() => host.setPlace(toolUseId, "inline")}>{WIDGET_LABELS.backHere}</Button>
                    </div>
                )}
            {host.overlay === null
                ? null
                : createPortal(
                    <WidgetView host={host} toolUseId={toolUseId} widget={widget} place={place} name={name} status={status} clip={clip} view={view}>
                        <WidgetFrame key={toolUseId} host={host} toolUseId={toolUseId} widget={widget} place={place} inputPartial={inputPartial} variant={{ kind: "main" }} />
                    </WidgetView>,
                    host.overlay,
                )}
        </div>
    );
}
