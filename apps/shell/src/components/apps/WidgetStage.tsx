"use client";

import { createContext, useCallback, useMemo, useState, type ReactNode } from "react";

import type { DisplayMode } from "@os-playground/apps";
import type { CallWidget } from "@os-playground/session";

import { sessionFiles, type Outcome, type SessionFile, type WidgetResource } from "@/lib/appsApi";

import { FilePicker } from "./FilePicker";
import { WidgetModal } from "./WidgetModal";

/**
 * 앱 화면이 서는 무대. 대화를 감싸고, 크게 본 화면과 작은 창이 대화 위에 뜨는 층을 갖는다.
 *
 * ⚠ **무대는 대화만 덮는다.** 크게 본 화면도 입력칸은 가리지 않아서, 화면을 띄운 채 말을 보낼 수 있다.
 * ⚠ 대화의 스크롤러는 제 안에 고정 위치를 가두므로(`contain`) 화면을 대화 밖의 층으로 옮겨 띄운다. 옮기면 iframe 이 다시 뜨고,
 *    화면은 저장한 상태(`states`)와 도구의 답으로 다시 선다. 크게 본 화면과 작은 창 사이와, 새 사건이 와서 대화를 다시 접을
 *    때는 다시 뜨지 않는다(`AppWidget.tsx`).
 * ⚠ 크게 본 화면과 작은 창은 하나씩만 둔다. 새 화면이 그 자리를 달라고 하면 앞의 것은 대화로 돌아간다.
 * ⚠ 화면이 받는다고 적은 표시 방식(`acceptedOf`)은 화면이 다시 떠도 남는다. 사람이 누르는 단추가 그 방식만 세운다.
 * ⚠ 화면이 연 모달(`window.openai.requestModal`)과 파일 고르기(`selectFiles`)는 창이 갖는 대화 상자다. 하나씩만 뜬다(7b).
 */
export interface ModalRequest
{
    readonly toolUseId: string;
    readonly widget: CallWidget;
    /** 모달에 띄울 화면 틀. 화면이 주지 않았으면 그 화면의 틀이다 */
    readonly uri: string;
    readonly params?: unknown;
}

interface Picking
{
    readonly files: ReadonlyArray<SessionFile>;
    readonly resolve: (files: ReadonlyArray<SessionFile>) => void;
}

export interface WidgetHost
{
    readonly sessionId: string;
    readonly modeOf: (toolUseId: string) => DisplayMode;
    readonly setMode: (toolUseId: string, mode: DisplayMode) => void;
    /** 화면이 마지막으로 저장한 상태. 장부에 닿기 전에 다시 띄운 화면도 이 값으로 연다 */
    readonly states: Map<string, unknown>;
    /** 읽어 둔 화면 틀. 화면을 다른 자리로 옮겨 다시 띄울 때 다시 읽지 않는다 */
    readonly resources: Map<string, Outcome<WidgetResource>>;
    /** 화면이 받는다고 적은 표시 방식. 비었으면 적지 않은 것이다 */
    readonly acceptedOf: (toolUseId: string) => ReadonlyArray<DisplayMode>;
    readonly declare: (toolUseId: string, modes: ReadonlyArray<DisplayMode>) => void;
    readonly overlay: HTMLDivElement | null;
    readonly openModal: (request: ModalRequest) => void;
    readonly closeModal: () => void;
    /** 세션의 파일에서 고르게 한다. 고르지 않고 닫으면 빈 목록이다 */
    readonly pickFiles: () => Promise<ReadonlyArray<SessionFile>>;
}

const NONE: ReadonlyArray<DisplayMode> = [];

export const WidgetHostContext = createContext<WidgetHost | null>(null);

export function WidgetStage({ sessionId, children }: { readonly sessionId: string; readonly children: ReactNode })
{
    const [modes, setModes] = useState<ReadonlyMap<string, DisplayMode>>(new Map());
    const [overlay, setOverlay] = useState<HTMLDivElement | null>(null);
    const [states] = useState(() => new Map<string, unknown>());
    const [resources] = useState(() => new Map<string, Outcome<WidgetResource>>());
    const [accepted, setAccepted] = useState<ReadonlyMap<string, ReadonlyArray<DisplayMode>>>(new Map());
    const [modal, setModal] = useState<ModalRequest | null>(null);
    const [picking, setPicking] = useState<Picking | null>(null);

    const declare = useCallback((toolUseId: string, modes: ReadonlyArray<DisplayMode>) => setAccepted((current) =>
        (current.get(toolUseId) ?? NONE).join() === modes.join() ? current : new Map([...current, [toolUseId, modes]])), []);

    const pickFiles = useCallback(async (): Promise<ReadonlyArray<SessionFile>> =>
    {
        const files = await sessionFiles(sessionId);

        return new Promise((resolve) => setPicking({ files, resolve }));
    }, [sessionId]);

    const host = useMemo<WidgetHost>(() => ({
        sessionId,
        modeOf: (toolUseId) => modes.get(toolUseId) ?? "inline",
        setMode: (toolUseId, mode) => setModes((current) =>
        {
            const next = new Map([...current].filter(([key, value]) => key !== toolUseId && (mode === "inline" || value !== mode)));

            if (mode !== "inline")
            {
                next.set(toolUseId, mode);
            }

            return next;
        }),
        states,
        resources,
        acceptedOf: (toolUseId) => accepted.get(toolUseId) ?? NONE,
        declare,
        overlay,
        openModal: setModal,
        closeModal: () => setModal(null),
        pickFiles,
    }), [sessionId, modes, overlay, states, resources, accepted, declare, pickFiles]);

    const finishPicking = (files: ReadonlyArray<SessionFile>): void =>
    {
        picking?.resolve(files);
        setPicking(null);
    };

    return (
        <WidgetHostContext value={host}>
            <div data-slot="widget-stage" className="relative flex min-h-0 flex-1 flex-col">
                {children}
                <div ref={setOverlay} data-slot="widget-overlay" className="pointer-events-none absolute inset-0 z-20" />
            </div>
            {modal === null ? null : <WidgetModal host={host} request={modal} />}
            {picking === null ? null : <FilePicker files={picking.files} onDone={finishPicking} />}
        </WidgetHostContext>
    );
}
