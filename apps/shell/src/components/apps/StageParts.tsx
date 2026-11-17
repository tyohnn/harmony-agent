"use client";

import { use, useEffect, useRef, type ReactNode, type RefObject } from "react";

import type { WidgetPlace } from "@os-playground/apps";

import { WidgetHostContext } from "./WidgetStage";

/**
 * 무대(`WidgetStage`) 안에서 위치를 측정하는 조각들. 무대는 세션의 콘텐츠 칸 전체를 감싸므로, 크게 본 화면 · 작은 패널이 어디에 설지는
 * 이 조각들이 측정한 값으로 정한다.
 *
 * ⚠ 측정은 `ResizeObserver` 로 한다. 사이드 패널의 핸들을 끌거나 셸의 크기가 바뀌면 다시 측정한다.
 */

/**
 * 요소의 크기가 바뀔 때마다 호출한다. `also` 도 함께 지켜본다(층의 크기가 바뀌면 거리도 바뀐다).
 *
 * ⚠ 그릴 때마다 다시 건다. 측정하는 함수가 지금의 무대를 읽어야 하고, 같은 값이면 무대가 다시 그리지 않으므로 실행되지 않는다.
 */
const useResize = (ref: RefObject<HTMLElement | null>, also: HTMLElement | null, changed: () => void): void =>
{
    useEffect(() =>
    {
        const target = ref.current;

        if (target === null)
        {
            return;
        }

        const observer = new ResizeObserver(() => changed());

        observer.observe(target);

        if (also !== null)
        {
            observer.observe(also);
        }

        changed();

        return () => observer.disconnect();
    });
};

/**
 * 대화 칸. 층의 오른쪽 · 아래 끝에서 얼마나 떨어졌는지를 측정해서 무대에 알린다. 작은 패널이 그만큼 비켜 대화 칸의 오른쪽 아래에 선다.
 */
export function StagePane({ children }: { readonly children: ReactNode })
{
    const host = use(WidgetHostContext);
    const pane = useRef<HTMLDivElement>(null);
    const overlay = host?.overlay ?? null;

    useResize(pane, overlay, () =>
    {
        if (host === null || pane.current === null || overlay === null)
        {
            return;
        }

        const inner = pane.current.getBoundingClientRect();
        const outer = overlay.getBoundingClientRect();

        host.setPaneInsets({ right: Math.max(0, Math.round(outer.right - inner.right)), bottom: Math.max(0, Math.round(outer.bottom - inner.bottom)) });
    });

    return <div ref={pane} data-slot="widget-stage-pane" className="relative flex min-h-0 flex-1 flex-col">{children}</div>;
}

/**
 * 입력칸의 위치. 크게 보는 화면이 있으면 콘텐츠 칸의 아래 가운데로 떠올라 그 화면 위에 선다(ChatGPT 의 fullscreen 처럼 입력칸이 항상 보인다).
 *
 * ⚠ 같은 요소의 위치만 바꾼다. 입력칸을 다른 곳에 다시 그리면 쓰던 텍스트와 붙인 파일을 잃는다.
 * ⚠ 떠오를 때의 기준은 무대(`relative`)다. 무대와 이 위치 사이에 위치를 잡는 요소(`relative` · `transform` · `contain`)를 두면 기준이 바뀐다.
 */
export function StageDock({ className, children }: { readonly className: string; readonly children: ReactNode })
{
    const host = use(WidgetHostContext);
    const dock = useRef<HTMLDivElement>(null);
    const fullscreen = host?.fullscreen === true;

    useResize(dock, null, () =>
    {
        if (host !== null && dock.current !== null && dock.current.offsetHeight !== host.dockHeight)
        {
            host.setDockHeight(dock.current.offsetHeight);
        }
    });

    return (
        <div
            ref={dock}
            data-slot="widget-stage-dock"
            data-floating={fullscreen ? "true" : "false"}
            className={fullscreen ? `${className} absolute inset-x-0 bottom-0 z-30` : className}
        >
            {children}
        </div>
    );
}

/**
 * 층에 선 화면의 위치. 층에 떠 있는 동안(사이드 패널 · 크게 보기 · 작은 패널) 화면이 받은 높이를 측정해서 무대에 알리고, 화면은 그 값을 `maxHeight` 로 받는다.
 * 대화 안이면 화면이 제 높이로 서므로 측정하지 않고 삭제한다.
 */
export function StageFrameArea({ toolUseId, place, children }: { readonly toolUseId: string; readonly place: WidgetPlace; readonly children: ReactNode })
{
    const host = use(WidgetHostContext);
    const area = useRef<HTMLDivElement>(null);
    const setFrameHeight = host?.setFrameHeight;
    const floating = place !== "inline";

    useResize(area, null, () =>
    {
        if (host !== null && area.current !== null)
        {
            const height = floating ? Math.round(area.current.clientHeight) : undefined;

            if (host.frameHeightOf(toolUseId) !== height)
            {
                host.setFrameHeight(toolUseId, height);
            }
        }
    });

    useEffect(() => () => setFrameHeight?.(toolUseId, undefined), [setFrameHeight, toolUseId]);

    return <div ref={area} data-slot="app-widget-frame-area" className={floating ? "flex min-h-0 flex-1 flex-col" : "flex flex-col"}>{children}</div>;
}

/**
 * 사이드 패널 안의 빈 영역. 사이드 패널에 선 화면은 이 영역에 그려지지 않고, 이 영역이 층 안에서 차지하는 사각형을 측정해서 무대에 알린다. 화면은 층에서
 * 그 사각형 위에 선다(`AppWidget`). 사이드 패널의 핸들을 끌거나 다른 사이드 패널이 열려 위치가 바뀌면 다시 측정한다.
 *
 * ⚠ 화면을 사이드 패널의 DOM 으로 옮기면 iframe 이 다시 로드된다. 그래서 위치만 측정한다. 대화 안의 빈 영역도 같은 이유이다(`useInlineSlot`).
 */
export function StagePanelSlot()
{
    const host = use(WidgetHostContext);
    const slot = useRef<HTMLDivElement>(null);
    const overlay = host?.overlay ?? null;
    const setPanelRect = host?.setPanelRect;

    useResize(slot, overlay, () =>
    {
        if (host === null || slot.current === null || overlay === null)
        {
            return;
        }

        const inner = slot.current.getBoundingClientRect();
        const outer = overlay.getBoundingClientRect();

        host.setPanelRect({ left: Math.round(inner.left - outer.left), top: Math.round(inner.top - outer.top), width: Math.round(inner.width), height: Math.round(inner.height) });
    });

    useEffect(() => () => setPanelRect?.(undefined), [setPanelRect]);

    return <div ref={slot} data-slot="widget-stage-panel" className="h-full min-h-0 w-full" />;
}
