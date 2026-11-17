"use client";

import { useEffect, useRef, useState } from "react";

import { readShowMessage, type FrameMessage, type PreviewKind, type ShowMessage } from "@/lib/drivePreview";

import { DeckView } from "./DeckView";
import { SheetView } from "./SheetView";
import type { Deck } from "./pptx";
import type { Sheet } from "./xlsx";

import "./preview.css";

/**
 * 미리 보기 프레임(`/drive-preview`) 안의 문서. 셸이 넘긴 바이트 하나를 그 방식(PDF · DOCX · PPTX · XLSX)으로 그린다.
 *
 * ⚠ **이 문서는 출처가 없다**(`sandbox allow-scripts`). 셸의 쿠키 · 저장소 · 창구에 닿지 못하고, 바이트도 스스로 받지 않는다.
 *    열리면 셸에 「준비됨」을 보내고, 셸이 보낸 「그리기」 하나만 받는다. 다른 window 에서 온 메시지는 버린다.
 * ⚠ 그린 뒤에는 「그림」, 읽지 못하면 「실패」를 보낸다. 셸은 실패하면 프레임을 내리고 받기로 넘어간다.
 * ⚠ 그리는 라이브러리는 그 방식을 선택한 뒤에 불러온다. 프레임 하나가 넷을 모두 받지 않게 한다.
 */
type View =
    | { readonly kind: "waiting" }
    | { readonly kind: "canvas"; readonly show: ShowMessage }
    | { readonly kind: "deck"; readonly deck: Deck }
    | { readonly kind: "sheets"; readonly sheets: ReadonlyArray<Sheet> };

const tell = (message: FrameMessage): void =>
{
    window.parent.postMessage(message, "*");
};

/** PPTX · XLSX 는 먼저 읽어 React 로 그리고, PDF · DOCX 는 칸을 세운 뒤 라이브러리가 그 안에 그린다 */
const parse = async (show: ShowMessage): Promise<View> =>
{
    switch (show.kind)
    {
        case "pptx":
            return { kind: "deck", deck: await (await import("./pptx")).readDeck(show.bytes) };
        case "xlsx":
            return { kind: "sheets", sheets: await (await import("./xlsx")).readWorkbook(show.bytes) };
        case "pdf":
        case "docx":
            return { kind: "canvas", show };
    }
};

const draw = async (kind: PreviewKind, bytes: ArrayBuffer, host: HTMLElement): Promise<void> =>
{
    if (kind === "pdf")
    {
        await (await import("./pdf")).renderPdf(bytes, host, Math.min(960, Math.max(320, host.clientWidth - 32)));
    }
    else if (kind === "docx")
    {
        await (await import("./docx")).renderDocx(bytes, host);
    }
};

export function PreviewDocument()
{
    const [view, setView] = useState<View>({ kind: "waiting" });
    const host = useRef<HTMLDivElement>(null);
    const started = useRef(false);

    useEffect(() =>
    {
        const listener = (event: MessageEvent): void =>
        {
            const show = event.source === window.parent ? readShowMessage(event.data) : undefined;

            if (show === undefined || started.current)
            {
                return;
            }

            started.current = true;
            parse(show).then(setView, () => tell({ type: "drive-preview/failed" }));
        };

        window.addEventListener("message", listener);
        tell({ type: "drive-preview/ready" });

        return () => window.removeEventListener("message", listener);
    }, []);

    useEffect(() =>
    {
        if (view.kind === "waiting")
        {
            return;
        }

        if (view.kind !== "canvas")
        {
            tell({ type: "drive-preview/shown" });

            return;
        }

        const element = host.current;

        if (element === null)
        {
            return;
        }

        draw(view.show.kind, view.show.bytes, element).then(() => tell({ type: "drive-preview/shown" }), () => tell({ type: "drive-preview/failed" }));
    }, [view]);

    switch (view.kind)
    {
        case "waiting":
            return null;
        case "deck":
            return <main aria-label="미리 보기" className="min-h-dvh bg-muted"><DeckView deck={view.deck} /></main>;
        case "sheets":
            return <main aria-label="미리 보기" className="h-dvh bg-background"><SheetView sheets={view.sheets} /></main>;
        case "canvas":
            return <main ref={host} aria-label="미리 보기" className={view.show.kind === "pdf" ? "flex min-h-dvh flex-col items-center gap-4 bg-muted p-4" : "docx-host min-h-dvh bg-muted"} />;
    }
}
