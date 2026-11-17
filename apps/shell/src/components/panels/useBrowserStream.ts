"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

import { openBrowser } from "@/lib/browserApi";
import { ack, closedReason, devicePoint, incoming, pageSize, STREAM_CONFIG, viewerHello, type BrowserTab, type ConsoleLine, type Device, type StreamFrame } from "@/lib/browserStream";

/** 사이드 패널이 들고 있는 콘솔의 줄 수 */
const CONSOLE_LIMIT = 200;

/**
 * 자리의 브라우저 스트림 하나(13b). 창구에서 보기 키를 받아 문지기에 잇고, 프레임을 캔버스에 그리며, 사이드 패널의 입력을 보낸다.
 *
 * ⚠ 열 때마다(`reconnect`) 보기 키를 새로 받는다. 키는 첫 메시지로만 보내고 주소에 담지 않는다.
 * ⚠ 프레임은 ack 로 한 장씩 받는다. 그린 뒤에 `seq` 를 돌려보내야 다음 프레임이 온다.
 * ⚠ 좌표는 그림이 덮는 페이지로 되돌린다(`pageSize`). 실물의 `deviceHeight` 는 그림의 높이와 다르다.
 * ⚠ 다시 열 때 갈 주소를 주면(`reconnect(url)`) 그 열기 하나에 담아 보낸다. 열리는 중에 주소를 따로 보내면 창구를 두 번 호출한다.
 * ⚠ 콘솔은 이 사이드 패널이 이어진 뒤에 온 줄만 있다. 지난 줄은 스트림이 다시 보내지 않는다. 오래된 줄부터 `CONSOLE_LIMIT` 을 넘으면 버린다.
 */
export type StreamPhase =
    | { readonly kind: "opening" }
    | { readonly kind: "live" }
    | { readonly kind: "closed"; readonly reason: string }
    | { readonly kind: "unavailable"; readonly reason: string }
    | { readonly kind: "error"; readonly reason: string };

export interface BrowserStream
{
    readonly phase: StreamPhase;
    /** 자리의 브라우저에 지금 떠 있는 주소 */
    readonly current: string;
    /** 자리의 브라우저의 탭들. 스트림이 `tabs` 로 보낸 턴 그대로다 */
    readonly tabs: ReadonlyArray<BrowserTab>;
    /** 그린 프레임의 수 */
    readonly frames: number;
    /** 이어진 뒤에 온 콘솔의 줄. 오래된 것부터 */
    readonly logs: ReadonlyArray<ConsoleLine>;
    readonly canvas: RefObject<HTMLCanvasElement | null>;
    /** 스트림이 열려 있으면 말 하나를 보낸다 */
    readonly send: (message: string) => void;
    /** 캔버스 위의 점을 페이지의 좌표로. 그림 밖이면 `undefined` */
    readonly pointOf: (event: { readonly clientX: number; readonly clientY: number }) => { readonly x: number; readonly y: number } | undefined;
    /** 보기 키를 새로 받아 다시 잇는다. 주소를 주면 열고 나서 그리로 간다 */
    readonly reconnect: (navigate?: string) => void;
}

/** base64 JPEG 를 그림으로 읽는다 */
const bitmapOf = async (data: string): Promise<ImageBitmap> =>
{
    const bytes = Uint8Array.from(atob(data), (character) => character.charCodeAt(0));

    return await createImageBitmap(new Blob([bytes], { type: "image/jpeg" }));
};

export const useBrowserStream = (sessionId: string): BrowserStream =>
{
    const [phase, setPhase] = useState<StreamPhase>({ kind: "opening" });
    const [current, setCurrent] = useState("");
    const [tabs, setTabs] = useState<ReadonlyArray<BrowserTab>>([]);
    const [frames, setFrames] = useState(0);
    const [logs, setLogs] = useState<ReadonlyArray<ConsoleLine>>([]);
    const [attempt, setAttempt] = useState(0);
    const canvas = useRef<HTMLCanvasElement | null>(null);
    const socket = useRef<WebSocket | null>(null);
    const device = useRef<Device>({ width: 0, height: 0 });
    const destination = useRef<string | undefined>(undefined);

    const draw = useCallback(async (frame: StreamFrame, live: WebSocket): Promise<void> =>
    {
        const target = canvas.current;

        try
        {
            const bitmap = await bitmapOf(frame.data);

            if (target !== null)
            {
                target.width = bitmap.width;
                target.height = bitmap.height;
                target.getContext("2d")?.drawImage(bitmap, 0, 0);
                device.current = pageSize(frame.metadata.deviceWidth, bitmap);
                setFrames((count) => count + 1);
            }

            bitmap.close();
        }
        catch
        {
            // 읽지 못한 프레임은 건너뛴다. ack 는 보내야 다음 프레임이 온다
        }

        if (live.readyState === WebSocket.OPEN)
        {
            live.send(ack(frame.seq));
        }
    }, []);

    useEffect(() =>
    {
        let cancelled = false;
        let live: WebSocket | null = null;

        const navigate = destination.current;

        destination.current = undefined;
        setPhase({ kind: "opening" });
        void openBrowser(sessionId, navigate).then((sent) =>
        {
            if (cancelled)
            {
                return;
            }

            if (!sent.ok)
            {
                setPhase({ kind: "error", reason: sent.error });

                return;
            }

            if (sent.value.kind === "unavailable")
            {
                setPhase({ kind: "unavailable", reason: sent.value.reason });

                return;
            }

            const { url, token } = sent.value;
            const opened = new WebSocket(url);

            live = opened;
            socket.current = opened;
            opened.addEventListener("open", () =>
            {
                opened.send(viewerHello(token));

                for (const message of STREAM_CONFIG)
                {
                    opened.send(message);
                }

                setPhase({ kind: "live" });
            });
            opened.addEventListener("message", (event: MessageEvent<unknown>) =>
            {
                const message = typeof event.data === "string" ? incoming(event.data) : undefined;

                if (message?.type === "frame")
                {
                    void draw(message, opened);
                }
                else if (message?.type === "tabs")
                {
                    setTabs(message.tabs);
                    setCurrent(message.url);
                }
                else if (message?.type === "url")
                {
                    // ⚠ `url` 은 활성 탭의 이동에만 온다. 제목은 다음 `tabs` 가 고친다
                    setTabs((list) => list.map((tab) => (tab.active ? { ...tab, url: message.url } : tab)));
                    setCurrent(message.url);
                }
                else if (message?.type === "console")
                {
                    setLogs((lines) => [...lines, message].slice(-CONSOLE_LIMIT));
                }
            });
            opened.addEventListener("close", (event) =>
            {
                if (!cancelled)
                {
                    setPhase({ kind: "closed", reason: closedReason(event.code) });
                }
            });
        });

        return () =>
        {
            cancelled = true;
            live?.close();
            socket.current = null;
        };
    }, [sessionId, attempt, draw]);

    const send = useCallback((message: string): void =>
    {
        if (socket.current?.readyState === WebSocket.OPEN)
        {
            socket.current.send(message);
        }
    }, []);

    const pointOf = useCallback((event: { readonly clientX: number; readonly clientY: number }) =>
    {
        const target = canvas.current;

        return target === null ? undefined : devicePoint(event.clientX, event.clientY, target.getBoundingClientRect(), device.current);
    }, []);

    const reconnect = useCallback((navigate?: string) =>
    {
        destination.current = navigate;
        setAttempt((count) => count + 1);
    }, []);

    return { phase, current, tabs, frames, logs, canvas, send, pointOf, reconnect };
};
