"use client";

import { use } from "react";
import { createPortal } from "react-dom";

import { switchModes, type DisplayMode } from "@os-playground/apps";
import type { CallWidget } from "@os-playground/session";
import { Button } from "@os-playground/ui/components/button";
import { X } from "@os-playground/ui/icons";

import { WIDGET_LABELS } from "./labels";
import { StageFrameArea } from "./StageParts";
import { WidgetFrame } from "./WidgetFrame";
import { WidgetHostContext, type WidgetHost } from "./WidgetStage";

/**
 * 대화 안의 앱 화면 자리. 화면(`WidgetFrame`)을 대화 안에 두거나, 크게 보기 · 작은 창이면 무대의 층으로 옮긴다.
 *
 * ⚠ 크게 보기는 콘텐츠 칸 전체(대화 칸에서 오른쪽 곁칸까지)를 덮고, 떠오른 입력칸의 높이만큼 아래를 비운다. 작은 창은 대화 칸의
 *    오른쪽 아래에 선다(`WidgetStage.tsx`).
 *
 * ⚠ 크게 본 화면과 작은 창 사이를 오가도 같은 요소라 iframe 이 다시 뜨지 않는다. 대화와 그 둘 사이를 옮기면 다시 뜬다.
 * ⚠ 답을 기다리는 화면(`widget.pending`)도 같은 자리에 선다. 답이 오면 같은 iframe 에 `tool-result` 를 보낸다(7b).
 */
/** 작은 창이 대화 칸의 오른쪽 · 아래 끝에서 떨어지는 거리(px). 예전의 `right-4 bottom-4` 와 같다 */
const PIP_GAP = 16;

function Overlay({ host, toolUseId, mode, name, children }: { readonly host: WidgetHost; readonly toolUseId: string; readonly mode: DisplayMode; readonly name: string; readonly children: React.ReactNode })
{
    // ⚠ 화면이 받는다고 적은 방식만 단추로 세운다(MCP Apps 명세의 MUST NOT). 대화로 돌리는 「닫기」는 늘 선다
    const others = switchModes(host.acceptedOf(toolUseId), mode);
    // ⚠ 화면 안에서 주소를 옮겼으면 「뒤로」를(창의 기록을 거슬러 브라우저의 뒤로와 같은 길로 화면을 옮긴다), 크게 볼 때 화면이 주소를 정했으면(setOpenInAppUrl) 「앱에서 열기」를 세운다
    const canGoBack = host.depthOf(toolUseId) > 0;
    const openInApp = mode === "fullscreen" ? host.openInAppOf(toolUseId) : undefined;
    const place = mode === "fullscreen"
        ? { paddingBottom: host.dockHeight }
        : { right: host.paneInsets.right + PIP_GAP, bottom: host.paneInsets.bottom + PIP_GAP };

    return (
        <div
            data-slot="app-widget-overlay"
            data-mode={mode}
            style={place}
            className={mode === "fullscreen"
                ? "pointer-events-auto absolute inset-0 flex flex-col bg-background"
                : "pointer-events-auto absolute flex h-80 w-96 flex-col overflow-hidden rounded-lg border border-border bg-card shadow-lg"}
        >
            <div className="flex h-10 shrink-0 items-center gap-2 border-b border-border px-3 text-[length:var(--ui-text-sm)]">
                {canGoBack ? <Button variant="ghost" size="xs" onClick={() => window.history.back()}>{WIDGET_LABELS.back}</Button> : null}
                <span className="truncate font-medium">{name}</span>
                <span className="ml-auto" />
                {openInApp === undefined ? null : (
                    <Button variant="ghost" size="xs" onClick={() => window.open(openInApp, "_blank", "noopener,noreferrer")}>{WIDGET_LABELS.openInApp}</Button>
                )}
                {others.map((other) => (
                    <Button key={other} variant="ghost" size="xs" onClick={() => host.setMode(toolUseId, other)}>
                        {other === "pip" ? WIDGET_LABELS.toPip : WIDGET_LABELS.toFullscreen}
                    </Button>
                ))}
                <Button variant="ghost" size="icon-xs" aria-label={WIDGET_LABELS.close} onClick={() => host.setMode(toolUseId, "inline")}>
                    <X aria-hidden />
                </Button>
            </div>
            <StageFrameArea toolUseId={toolUseId}>{children}</StageFrameArea>
        </div>
    );
}

export function AppWidget({ toolUseId, widget, inputPartial }: { readonly toolUseId: string; readonly widget: CallWidget; readonly inputPartial: boolean })
{
    const host = use(WidgetHostContext);

    if (host === null)
    {
        return null;
    }

    const mode = host.modeOf(toolUseId);
    const frame = <WidgetFrame key={toolUseId} host={host} toolUseId={toolUseId} widget={widget} mode={mode} inputPartial={inputPartial} variant={{ kind: "main" }} />;
    const cached = host.resources.get(toolUseId);
    const name = cached?.ok === true ? cached.value.name ?? widget.tool : widget.tool;
    const status = widget.cancelled !== undefined ? "cancelled" : widget.pending === true ? "pending" : "ready";

    if (mode === "inline")
    {
        return <div data-slot="app-widget" data-flavor={widget.flavor} data-mode={mode} data-status={status}>{frame}</div>;
    }

    return (
        <div data-slot="app-widget" data-flavor={widget.flavor} data-mode={mode} data-status={status} className="flex items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2 text-[length:var(--ui-text-xs)] text-muted-foreground">
            <span>{name} · {WIDGET_LABELS.away[mode]}</span>
            <Button variant="link" size="xs" className="ml-auto" onClick={() => host.setMode(toolUseId, "inline")}>{WIDGET_LABELS.backHere}</Button>
            {host.overlay === null ? null : createPortal(<Overlay host={host} toolUseId={toolUseId} mode={mode} name={name}>{frame}</Overlay>, host.overlay)}
        </div>
    );
}
