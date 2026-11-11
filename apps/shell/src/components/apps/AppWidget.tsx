"use client";

import { use, type CSSProperties } from "react";
import { createPortal } from "react-dom";

import { displayModeOf, switchPlaces, type WidgetPlace } from "@os-playground/apps";
import type { CallWidget } from "@os-playground/session";
import { Button } from "@os-playground/ui/components/button";
import { X } from "@os-playground/ui/icons";

import { WIDGET_LABELS } from "./labels";
import { StageFrameArea } from "./StageParts";
import { ShareWidget } from "./ShareWidget";
import { CommentLayer, CommentsToggle } from "./WidgetComments";
import { WidgetFrame } from "./WidgetFrame";
import { WidgetHostContext, type WidgetHost } from "./WidgetStage";

/** 작은 창이 대화 칸의 오른쪽 · 아래 끝에서 떨어지는 거리(px). 예전의 `right-4 bottom-4` 와 같다 */
const PIP_GAP = 16;

const TO_PLACE: Readonly<Record<Exclude<WidgetPlace, "inline">, string>> = { panel: WIDGET_LABELS.toPanel, fullscreen: WIDGET_LABELS.toFullscreen, pip: WIDGET_LABELS.toPip };

/** 화면의 이름. 읽어 둔 틀에 이름이 없으면 도구 이름이다 */
const nameOf = (host: WidgetHost, toolUseId: string, tool: string): string =>
{
    const cached = host.resources.get(toolUseId);

    return cached?.ok === true ? cached.value.name ?? tool : tool;
};

/**
 * 화면을 감싸는 틀의 도구. 어느 자리에서나 같은 것이 선다: 화면 안에서 옮겼으면 「뒤로」, 곁칸 · 크게 보기에서 화면이 정한 「앱에서 열기」, 화면이 받는 다른 자리,
 * 댓글, 세션 안의 화면이면 「공유」(2026-11-10, 3a). 대화 안의 화면은 화면 위 한 줄에 같은 도구를 세운다(2026-11-10, 4단계).
 *
 * ⚠ 화면이 받는다고 적은 방식으로 알릴 자리만 단추로 세운다(MCP Apps 명세의 MUST NOT, `switchPlaces`).
 */
export function FrameTools({ host, toolUseId, place }: { readonly host: WidgetHost; readonly toolUseId: string; readonly place: WidgetPlace })
{
    const others = switchPlaces(host.acceptedOf(toolUseId), place, { panel: host.panelAvailable });
    const canGoBack = host.depthOf(toolUseId) > 0;
    // ⚠ 「앱에서 열기」는 앱이 fullscreen 으로 받는 자리(곁칸 · 크게 보기)에만 세운다. ChatGPT 의 setOpenInAppUrl 이 크게 볼 때의 주소다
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

/** 곁칸의 머리에 서는 화면의 이름. 곁칸에 선 화면이 없으면 비운다 */
export function AppPanelTitle({ fallback }: { readonly fallback: string })
{
    const host = use(WidgetHostContext);
    const toolUseId = host?.panelWidget;

    return <>{host === null || toolUseId === undefined ? fallback : nameOf(host, toolUseId, fallback)}</>;
}

/** 곁칸의 머리에 서는 틀의 도구 */
export function AppPanelTools()
{
    const host = use(WidgetHostContext);
    const toolUseId = host?.panelWidget;

    return host === null || toolUseId === undefined ? null : <FrameTools host={host} toolUseId={toolUseId} place="panel" />;
}

const overlayStyle = (host: WidgetHost, place: Exclude<WidgetPlace, "inline">): CSSProperties =>
{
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

const OVERLAY_CLASS: Readonly<Record<Exclude<WidgetPlace, "inline">, string>> = {
    fullscreen: "pointer-events-auto absolute inset-0 flex flex-col bg-background",
    panel: "pointer-events-auto absolute flex flex-col bg-background",
    pip: "pointer-events-auto absolute flex h-80 w-96 flex-col overflow-hidden rounded-lg border border-border bg-card shadow-lg",
};

function Overlay({ host, toolUseId, place, name, children }: { readonly host: WidgetHost; readonly toolUseId: string; readonly place: Exclude<WidgetPlace, "inline">; readonly name: string; readonly children: React.ReactNode })
{
    return (
        <div data-slot="app-widget-overlay" data-mode={place} style={overlayStyle(host, place)} className={OVERLAY_CLASS[place]}>
            {place === "panel" ? null : (
                <div className="flex h-10 shrink-0 items-center gap-2 border-b border-border px-3 text-[length:var(--ui-text-sm)]">
                    <span className="truncate font-medium">{name}</span>
                    <span className="ml-auto" />
                    <FrameTools host={host} toolUseId={toolUseId} place={place} />
                    <Button variant="ghost" size="icon-xs" aria-label={WIDGET_LABELS.close} onClick={() => host.setPlace(toolUseId, "inline")}>
                        <X aria-hidden />
                    </Button>
                </div>
            )}
            <div className="relative flex min-h-0 flex-1 flex-col">
                <StageFrameArea toolUseId={toolUseId}>{children}</StageFrameArea>
                <CommentLayer host={host} toolUseId={toolUseId} />
            </div>
        </div>
    );
}

/**
 * 대화 안의 앱 화면 자리. 화면(`WidgetFrame`)을 대화 안에 두거나, 곁칸 · 크게 보기 · 작은 창이면 무대의 층으로 옮긴다.
 *
 * ⚠ **화면을 감싸는 틀의 도구(`FrameTools`)는 하나다.** 대화 안은 화면 위 한 줄(`app-widget-tools`, 높이는 늘 잡고 단추는 답이 온 화면에만)에, 크게 보기 · 작은 창은 층의 머리에,
 *    곁칸은 곁칸의 머리에 같은 도구를 세운다. 대화 안에서도 댓글 층(`CommentLayer`)이 화면에 겹친다.
 *    곁칸은 제 머리에 이름과 닫기가 있어 층에는 머리 없이 화면만 선다.
 * ⚠ 크게 보기는 콘텐츠 칸 전체(대화 칸에서 오른쪽 곁칸까지)를 덮고, 떠오른 입력칸의 높이만큼 아래를 비운다. 작은 창은 대화 칸의
 *    오른쪽 아래에, 곁칸의 화면은 곁칸의 빈 자리(`StagePanelSlot`)가 잰 사각형 위에 선다(`WidgetStage.tsx`).
 *
 * ⚠ 곁칸 · 크게 보기 · 작은 창 사이를 오가도 같은 요소라 iframe 이 다시 뜨지 않는다. 대화와 그 셋 사이를 옮기면 다시 뜬다.
 * ⚠ 답을 기다리는 화면(`widget.pending`)도 같은 자리에 선다. 답이 오면 같은 iframe 에 `tool-result` 를 보낸다(7b).
 */
export function AppWidget({ toolUseId, widget, inputPartial }: { readonly toolUseId: string; readonly widget: CallWidget; readonly inputPartial: boolean })
{
    const host = use(WidgetHostContext);

    if (host === null)
    {
        return null;
    }

    const place = host.placeOf(toolUseId);
    const frame = <WidgetFrame key={toolUseId} host={host} toolUseId={toolUseId} widget={widget} place={place} inputPartial={inputPartial} variant={{ kind: "main" }} />;
    const name = nameOf(host, toolUseId, widget.tool);
    const status = widget.cancelled !== undefined ? "cancelled" : widget.pending === true ? "pending" : "ready";

    if (place === "inline")
    {
        return (
            <div data-slot="app-widget" data-flavor={widget.flavor} data-mode={place} data-status={status} className="flex flex-col gap-1">
                {/* ⚠ 줄은 늘 서서 높이를 잡아 둔다. 답이 오기 전에는 단추만 비워, 답이 와도 화면이 밀리지 않는다 */}
                <div data-slot="app-widget-tools" role="toolbar" aria-label={WIDGET_LABELS.toolsOf(name)} className="flex h-[var(--control-height-xs)] items-center justify-end gap-1">
                    {status === "ready" ? <FrameTools host={host} toolUseId={toolUseId} place={place} /> : null}
                </div>
                <div className="relative">
                    {frame}
                    <CommentLayer host={host} toolUseId={toolUseId} />
                </div>
            </div>
        );
    }

    return (
        <div data-slot="app-widget" data-flavor={widget.flavor} data-mode={place} data-status={status} className="flex items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2 text-[length:var(--ui-text-xs)] text-muted-foreground">
            <span>{name} · {WIDGET_LABELS.away[place]}</span>
            <Button variant="link" size="xs" className="ml-auto" onClick={() => host.setPlace(toolUseId, "inline")}>{WIDGET_LABELS.backHere}</Button>
            {host.overlay === null ? null : createPortal(<Overlay host={host} toolUseId={toolUseId} place={place} name={name}>{frame}</Overlay>, host.overlay)}
        </div>
    );
}
