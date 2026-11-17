"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import type { SpaceScope } from "@os-playground/agents";
import { cn } from "@os-playground/ui/lib/utils";

import { PREVIEW_PATH, readFrameMessage, type PreviewKind, type ShowMessage } from "@/lib/drivePreview";
import { paths } from "@/lib/paths";

/**
 * 문서(PDF · DOCX · PPTX · XLSX) 하나의 미리 보기. 출처 없는 프레임(`/drive-preview`)을 열고, 셸이 받은 바이트를 그 프레임에 넘긴다.
 *
 * ⚠ **바이트는 항상 드라이브 창구(`/api/drive/raw`)에서 받는다.** 창구가 공간 · 버전의 판정을 지나야 바이트를 준다. 지난 버전이면 그 버전의 바이트다.
 * ⚠ 프레임이 보낸 메시지는 출처가 `"null"` 이라 출처로 가리지 못한다. 보낸 window 가 이 프레임(`contentWindow`)인지로만 듣는다.
 * ⚠ 바이트를 받지 못하거나, 프레임이 읽지 못했다고 하거나, `TIMEOUT` 안에 그리지 못하면 프레임을 내리고 `fallback`(받기 안내)을 세운다.
 */
const TIMEOUT = 20_000;

type State = "loading" | "shown" | "failed";

export function FilePreview({ space, path, version, kind, fallback, className }: {
    readonly space: SpaceScope;
    readonly path: string;
    readonly version: number;
    readonly kind: PreviewKind;
    readonly fallback: ReactNode;
    readonly className?: string;
})
{
    const [state, setState] = useState<State>("loading");
    const frame = useRef<HTMLIFrameElement>(null);
    const name = path.split("/").at(-1) ?? path;

    useEffect(() =>
    {
        setState("loading");

        const abort = new AbortController();
        let bytes: ArrayBuffer | undefined;
        let ready = false;
        let sent = false;

        const send = (): void =>
        {
            const target = frame.current?.contentWindow;

            if (sent || !ready || bytes === undefined || target === null || target === undefined)
            {
                return;
            }

            sent = true;

            const message: ShowMessage = { type: "drive-preview/show", kind, name, bytes };

            // ⚠ 프레임은 출처가 없어 대상 출처를 적을 수 없다. 보낼 곳은 이 프레임의 window 하나다
            target.postMessage(message, "*", [bytes]);
        };

        const listener = (event: MessageEvent): void =>
        {
            const message = event.source === frame.current?.contentWindow ? readFrameMessage(event.data) : undefined;

            switch (message?.type)
            {
                case "drive-preview/ready":
                    ready = true;
                    send();
                    break;
                case "drive-preview/shown":
                    setState((now) => (now === "loading" ? "shown" : now));
                    break;
                case "drive-preview/failed":
                    setState("failed");
                    break;
                case undefined:
                    break;
            }
        };

        window.addEventListener("message", listener);

        const timer = window.setTimeout(() => setState((now) => (now === "loading" ? "failed" : now)), TIMEOUT);

        fetch(paths.driveRawApi(space, path, version), { signal: abort.signal })
            .then(async (response) =>
            {
                if (!response.ok)
                {
                    throw new Error(`바이트를 받지 못했다(${response.status})`);
                }

                bytes = await response.arrayBuffer();
                send();
            })
            .catch(() =>
            {
                if (!abort.signal.aborted)
                {
                    setState("failed");
                }
            });

        return () =>
        {
            abort.abort();
            window.clearTimeout(timer);
            window.removeEventListener("message", listener);
        };
    }, [space, path, version, kind, name]);

    if (state === "failed")
    {
        return fallback;
    }

    return (
        <iframe
            ref={frame}
            key={`${path}:${version}`}
            src={PREVIEW_PATH}
            sandbox="allow-scripts"
            title={`${name} 미리 보기`}
            data-state={state}
            className={cn("w-full border-0 bg-muted transition-opacity", state === "loading" ? "opacity-0" : "opacity-100", className)}
        />
    );
}
