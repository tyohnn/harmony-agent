"use client";

import { createContext, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

import { withPlace, type DisplayMode, type WidgetPlace } from "@os-playground/apps";
import type { CallWidget } from "@os-playground/session";

import type { CommentsSnapshot } from "@/lib/commentsApi";
import { sessionFiles, type Outcome, type SessionFile, type WidgetResource } from "@/lib/appsApi";

import { FilePicker } from "./FilePicker";
import { LinkConfirm } from "./LinkConfirm";
import { useWidgetComments, type CommentAgent, type CommentsHost } from "./useWidgetComments";
import { WidgetModal } from "./WidgetModal";

/**
 * 앱 화면이 서는 무대. 세션의 콘텐츠 칸(왼쪽 사이드바를 뺀 헤더 · 대화 · 입력칸 · 오른쪽 사이드 패널)을 감싸고, 크게 본 화면과 작은 패널이
 * 그 위에 열리는 층을 갖는다.
 *
 * ⚠ **크게 본 화면은 콘텐츠 칸 전체를 덮는다.** 대화 칸에서 시작해 오른쪽 사이드 패널(세션 정보 · 파일 등)까지 가린다. ChatGPT 의 fullscreen 처럼
 *    입력칸은 그 위에 떠서 항상 보이고(`StageDock`), 화면은 입력칸의 높이만큼 비워 둔 위쪽을 쓴다. 닫으면 층이 비고 칸이 그대로 드러난다.
 * ⚠ **작은 패널은 대화 칸의 오른쪽 아래에 선다.** 층은 콘텐츠 칸 하나라서, 대화 칸이 층의 오른쪽 · 아래에서 얼마나 떨어졌는지
 *    (`StagePane` 이 측정한 `paneInsets`)만큼 비켜 둔다. 사이드 패널을 가리지 않는다.
 * ⚠ 크게 본 화면과 작은 패널이 화면에 주는 높이(`maxHeight`)는 층에서 화면이 실제로 받은 높이다(`frameHeightOf`).
 * ⚠ **화면은 어느 위치에서나 층에 선다(2026-11-11).** 대화의 스크롤러는 제 안에 고정 위치를 가두므로(`contain`) 대화 안의 화면도 층에 두고,
 *    대화에는 높이를 잡은 빈 영역만 남겨 화면을 매 프레임 그 사각형 위로 옮긴다(`useInlineSlot`). 그래서 대화 · 사이드 패널 · 크게 보기 · 작은 패널 사이를
 *    오가도, 새 이벤트가 와서 대화를 다시 접어도 iframe 이 다시 로드되지 않는다(`AppWidget.tsx`). 화면이 다시 로드되는 것은 세션을 떠났다 올 때뿐이고,
 *    그때는 저장한 상태(`states`)와 도구의 답으로 다시 선다.
 * ⚠ **사이드 패널도 화면이 서는 위치다.** 화면은 사이드 패널의 DOM 으로 옮기지 않고 층에 열어, 사이드 패널에 둔 빈 영역(`StagePanelSlot`)이 측정한 사각형 위에 세운다.
 *    그래서 대화 · 사이드 패널 · 크게 보기 · 작은 패널 사이를 오가도 iframe 이 다시 로드되지 않는다. 앱에게는 `fullscreen` 으로 알린다(`@os-playground/apps` 의 `place.ts`).
 *    사이드 패널을 열고 닫는 일은 세션 화면이 하므로, 사이드 패널에 선 화면이 바뀌면 `onPanelChange` 로 알린다. 그 함수가 없는 무대(드라이브)는 사이드 패널을 세우지 않는다.
 * ⚠ 사이드 패널 · 크게 보기 · 작은 패널에는 각각 화면 하나만 둔다. 새 화면이 그 위치를 달라고 하면 앞의 것은 대화로 돌아간다(`withPlace`).
 * ⚠ 화면이 받는다고 적은 표시 방식(`acceptedOf`)은 화면이 다시 떠도 남는다. 사람이 누르는 버튼이 그 방식만 세운다.
 * ⚠ 화면이 연 모달(`window.openai.requestModal`)과 파일 선택(`selectFiles`)은 셸이 갖는 대화 상자다. 하나씩만 열린다(7b).
 * ⚠ 화면이 연 바깥 링크가 앱이 적은 되돌아올 곳(`redirect_domains`) 밖이면 셸이 사람에게 묻는다(`confirmLink`). 화면마다의 「앱에서 열기」
 *    주소(`setOpenInAppUrl`) · 화면 안의 깊이(`openai/navigation`) · 연결하라는 표시(도구가 연결이나 범위를 청했다)도 무대가 든다. 화면이 다른
 *    위치로 옮겨 다시 열어도 남는다.
 * ⚠ 세션 없는 무대(`sessionId` 가 없음)는 드라이브의 링크를 연 화면이다(2026-11-06). 화면이 호출하는 도구 · 목록 · 프레임은 호출한 사람의 연결로 가고,
 *    세션에 하는 일(말 보내기 · 문맥 · 상태 저장 · 세션 파일)은 없다.
 */
export interface ModalRequest
{
    readonly toolUseId: string;
    readonly widget: CallWidget;
    /** 모달에 열 화면 프레임. 화면이 주지 않았으면 그 화면의 프레임이다 */
    readonly uri: string;
    readonly params?: unknown;
}

interface Picking
{
    readonly files: ReadonlyArray<SessionFile>;
    readonly resolve: (files: ReadonlyArray<SessionFile>) => void;
}

interface Confirming
{
    readonly appName: string;
    readonly url: string;
    readonly resolve: (open: boolean) => void;
}

/** 키 하나의 값을 바꾼 새 Map. 값이 `undefined` 면 삭제한다. 같으면 그대로 돌려준다 */
const withEntry = <T,>(current: ReadonlyMap<string, T>, key: string, value: T | undefined): ReadonlyMap<string, T> =>
{
    if (current.get(key) === value)
    {
        return current;
    }

    const next = new Map(current);

    if (value === undefined)
    {
        next.delete(key);
    }
    else
    {
        next.set(key, value);
    }

    return next;
};

/** 대화 칸이 층의 오른쪽 · 아래 끝에서 떨어진 거리(px). 작은 패널을 대화 칸 안에 두려고 측정한다 */
export interface PaneInsets
{
    readonly right: number;
    readonly bottom: number;
}

const NO_INSETS: PaneInsets = { right: 0, bottom: 0 };

/** 사이드 패널의 빈 영역이 층 안에서 차지하는 사각형(px) */
export interface PanelRect
{
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
}

/** 사이드 패널에 선 화면. 세션 화면이 이 값으로 사이드 패널을 열고, 사이드 패널의 닫기가 `close` 를 호출한다 */
export interface StagePanel
{
    readonly toolUseId: string;
    readonly close: () => void;
}

export interface WidgetHost
{
    /** 화면이 선 세션. 드라이브의 링크로 연 화면이면 없다 */
    readonly sessionId: string | undefined;
    /** 화면이 선 위치. 앱에게는 그 위치의 표시 방식(`displayModeOf`)으로 알린다 */
    readonly placeOf: (toolUseId: string) => WidgetPlace;
    readonly setPlace: (toolUseId: string, place: WidgetPlace) => void;
    /** 이 무대에 사이드 패널이 있는가 */
    readonly panelAvailable: boolean;
    /** 사이드 패널에 선 화면 */
    readonly panelWidget: string | undefined;
    /** 사이드 패널의 빈 영역이 측정한 사각형. 사이드 패널이 아직 서지 않았으면 없다 */
    readonly panelRect: PanelRect | undefined;
    readonly setPanelRect: (rect: PanelRect | undefined) => void;
    /** 화면이 마지막으로 저장한 상태. DB 에 닿기 전에 다시 연 화면도 이 값으로 연다 */
    readonly states: Map<string, unknown>;
    /** 읽어 둔 화면 프레임. 화면을 다른 위치로 옮겨 다시 열 때 다시 읽지 않는다 */
    readonly resources: Map<string, Outcome<WidgetResource>>;
    /** 화면이 받는다고 적은 표시 방식. 비었으면 적지 않은 것이다 */
    readonly acceptedOf: (toolUseId: string) => ReadonlyArray<DisplayMode>;
    readonly declare: (toolUseId: string, modes: ReadonlyArray<DisplayMode>) => void;
    readonly overlay: HTMLDivElement | null;
    readonly openModal: (request: ModalRequest) => void;
    readonly closeModal: () => void;
    /** 세션의 파일에서 선택하게 한다. 선택하지 않고 닫으면 빈 목록이다 */
    readonly pickFiles: () => Promise<ReadonlyArray<SessionFile>>;
    /** 바깥 링크를 열지 사람에게 묻는다. 열기를 누르면 `true` */
    readonly confirmLink: (appName: string, url: string) => Promise<boolean>;
    /** 화면이 정한 「앱에서 열기」 주소. 없으면 버튼을 세우지 않는다 */
    readonly openInAppOf: (toolUseId: string) => string | undefined;
    readonly setOpenInApp: (toolUseId: string, href: string | undefined) => void;
    /** 화면 안의 깊이(`history.pushState` 를 몇 번 했는지). 0 보다 크면 「뒤로」를 세운다 */
    readonly depthOf: (toolUseId: string) => number;
    readonly setDepth: (toolUseId: string, depth: number) => void;
    /** 도구가 연결이나 더 넓은 범위를 청한 화면. 그 화면 아래에 연결하기를 세운다 */
    readonly connectNeeded: (toolUseId: string) => boolean;
    readonly needConnect: (toolUseId: string) => void;
    /** 크게 보는 화면이 있는가. 입력칸이 그 위로 떠오른다 */
    readonly fullscreen: boolean;
    /** 층에서 화면이 받은 높이(px). 대화 안에 있거나 아직 측정하지 않았으면 없다. 바꾸는 함수는 항상 같은 함수다 */
    readonly frameHeightOf: (toolUseId: string) => number | undefined;
    readonly setFrameHeight: (toolUseId: string, height: number | undefined) => void;
    /** 입력칸 영역의 높이(px). 크게 본 화면이 그만큼 아래를 비운다 */
    readonly dockHeight: number;
    readonly setDockHeight: (height: number) => void;
    readonly paneInsets: PaneInsets;
    readonly setPaneInsets: (insets: PaneInsets) => void;
    /** 화면 댓글(2a). 세션이 없는 무대에는 없다 */
    readonly comments: CommentsHost | undefined;
}

const NONE: ReadonlyArray<DisplayMode> = [];

export const WidgetHostContext = createContext<WidgetHost | null>(null);

export function WidgetStage({ sessionId, agent, comments: served, onPanelChange, children }: { readonly sessionId?: string; readonly agent?: CommentAgent; readonly comments?: CommentsSnapshot; readonly onPanelChange?: (panel: StagePanel | null) => void; readonly children: ReactNode })
{
    const [places, setPlaces] = useState<ReadonlyMap<string, WidgetPlace>>(new Map());
    const [panelRect, setPanelRectState] = useState<PanelRect | undefined>(undefined);
    const [overlay, setOverlay] = useState<HTMLDivElement | null>(null);
    const [states] = useState(() => new Map<string, unknown>());
    const [resources] = useState(() => new Map<string, Outcome<WidgetResource>>());
    const [accepted, setAccepted] = useState<ReadonlyMap<string, ReadonlyArray<DisplayMode>>>(new Map());
    const [modal, setModal] = useState<ModalRequest | null>(null);
    const [picking, setPicking] = useState<Picking | null>(null);
    const [confirming, setConfirming] = useState<Confirming | null>(null);
    const [openInApp, setOpenInAppMap] = useState<ReadonlyMap<string, string>>(new Map());
    const [depths, setDepths] = useState<ReadonlyMap<string, number>>(new Map());
    const [connects, setConnects] = useState<ReadonlyMap<string, true>>(new Map());
    const [frameHeights, setFrameHeights] = useState<ReadonlyMap<string, number>>(new Map());
    const [dockHeight, setDockHeight] = useState(0);
    const [paneInsets, setPaneInsetsState] = useState<PaneInsets>(NO_INSETS);
    const comments = useWidgetComments(sessionId, agent, served);

    const setFrameHeight = useCallback((toolUseId: string, height: number | undefined) => setFrameHeights((current) => withEntry(current, toolUseId, height)), []);
    const setPaneInsets = useCallback((insets: PaneInsets) => setPaneInsetsState((current) =>
        current.right === insets.right && current.bottom === insets.bottom ? current : insets), []);

    const declare = useCallback((toolUseId: string, modes: ReadonlyArray<DisplayMode>) => setAccepted((current) =>
        (current.get(toolUseId) ?? NONE).join() === modes.join() ? current : new Map([...current, [toolUseId, modes]])), []);

    const pickFiles = useCallback(async (): Promise<ReadonlyArray<SessionFile>> =>
    {
        const files = sessionId === undefined ? [] : await sessionFiles(sessionId);

        return new Promise((resolve) => setPicking({ files, resolve }));
    }, [sessionId]);

    const setPanelRect = useCallback((rect: PanelRect | undefined) => setPanelRectState((current) =>
        current?.left === rect?.left && current?.top === rect?.top && current?.width === rect?.width && current?.height === rect?.height ? current : rect), []);
    const panelWidget = [...places].find(([, place]) => place === "panel")?.[0];

    useEffect(() =>
    {
        onPanelChange?.(panelWidget === undefined ? null : { toolUseId: panelWidget, close: () => setPlaces((current) => withPlace(current, panelWidget, "inline")) });
    }, [onPanelChange, panelWidget]);

    const confirmLink = useCallback(async (appName: string, url: string): Promise<boolean> => new Promise((resolve) => setConfirming({ appName, url, resolve })), []);

    const host = useMemo<WidgetHost>(() => ({
        sessionId,
        placeOf: (toolUseId) => places.get(toolUseId) ?? "inline",
        setPlace: (toolUseId, place) => setPlaces((current) => withPlace(current, toolUseId, place === "panel" && onPanelChange === undefined ? "fullscreen" : place)),
        panelAvailable: onPanelChange !== undefined,
        panelWidget,
        panelRect,
        setPanelRect,
        states,
        resources,
        acceptedOf: (toolUseId) => accepted.get(toolUseId) ?? NONE,
        declare,
        overlay,
        openModal: setModal,
        closeModal: () => setModal(null),
        pickFiles,
        confirmLink,
        openInAppOf: (toolUseId) => openInApp.get(toolUseId),
        setOpenInApp: (toolUseId, href) => setOpenInAppMap((current) => withEntry(current, toolUseId, href)),
        depthOf: (toolUseId) => depths.get(toolUseId) ?? 0,
        setDepth: (toolUseId, depth) => setDepths((current) => withEntry(current, toolUseId, depth === 0 ? undefined : depth)),
        connectNeeded: (toolUseId) => connects.has(toolUseId),
        needConnect: (toolUseId) => setConnects((current) => withEntry(current, toolUseId, true)),
        fullscreen: [...places.values()].includes("fullscreen"),
        frameHeightOf: (toolUseId) => frameHeights.get(toolUseId),
        setFrameHeight,
        dockHeight,
        setDockHeight,
        paneInsets,
        setPaneInsets,
        comments,
    }), [comments, sessionId, places, onPanelChange, panelWidget, panelRect, setPanelRect, overlay, states, resources, accepted, declare, pickFiles, confirmLink, openInApp, depths, connects, frameHeights, setFrameHeight, dockHeight, paneInsets, setPaneInsets]);

    const finishPicking = (files: ReadonlyArray<SessionFile>): void =>
    {
        picking?.resolve(files);
        setPicking(null);
    };

    const finishConfirming = (open: boolean): void =>
    {
        confirming?.resolve(open);
        setConfirming(null);
    };

    return (
        <WidgetHostContext value={host}>
            <div data-slot="widget-stage" className="relative flex min-h-0 flex-1 flex-col">
                {children}
                <div ref={setOverlay} data-slot="widget-overlay" className="pointer-events-none absolute inset-0 z-20" />
            </div>
            {modal === null ? null : <WidgetModal host={host} request={modal} />}
            {picking === null ? null : <FilePicker files={picking.files} onDone={finishPicking} />}
            {confirming === null ? null : <LinkConfirm appName={confirming.appName} url={confirming.url} onDone={finishConfirming} />}
        </WidgetHostContext>
    );
}
