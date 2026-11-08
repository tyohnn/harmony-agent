"use client";

import { useMemo, useState, type KeyboardEvent, type PointerEvent, type WheelEvent } from "react";

import { Button } from "@os-playground/ui/components/button";
import { Spinner } from "@os-playground/ui/components/spinner";
import { ExternalLink, Info, RefreshCw } from "@os-playground/ui/icons";

import {
    WebPreview,
    WebPreviewBody,
    WebPreviewConsole,
    WebPreviewNavigation,
    WebPreviewNavigationButton,
    WebPreviewUrl,
    type WebPreviewLog,
} from "@/components/ai-elements/web-preview";
import { ErrorText } from "@/components/screen/ErrorText";
import { openBrowser } from "@/lib/browserApi";
import { addressOf, consoleClock, keyInput, mouseInput, openableInTab, wheelInput } from "@/lib/browserStream";

import { useBrowserStream, type StreamPhase } from "./useBrowserStream";

/**
 * 「브라우저」 곁칸(13b). 세션의 자리(배포 × 자리)의 샌드박스에 뜬 브라우저를 비춘다. 사람과 에이전트, 그리고 이 대화를 보는 사람이 같은 브라우저를 본다
 * (`docs/decisions/2026-11-08-원격-브라우저는-자리의-샌드박스에서-agent-browser-로-띄우고-창은-그-스트림을-비춘다.md`).
 *
 * ⚠ 띠는 늘 선다. 여기서 로그인한 계정은 에이전트와 이 대화를 보는 사람도 쓴다는 것을 사람이 알고 써야 한다.
 * ⚠ 주소 줄 · 띠 · 화면의 틀은 열리는 중에도, 켤 수 없을 때도 같다. 까닭은 화면 자리에 선다.
 * ⚠ 「새 탭으로 열기」는 사람의 브라우저로 여는 것이라 자리의 브라우저의 로그인을 잇지 않는다.
 * ⚠ 스트림 잇기와 입력의 좌표는 `useBrowserStream` 이 한다. 틀은 AI Elements 의 Web Preview 이고 화면 자리에 iframe 대신 캔버스를 둔다.
 * ⚠ 「새로고침」은 지금 주소를 다시 연다. 여는 동안 그 단추의 아이콘이 스피너가 되어 주소 줄의 폭이 바뀌지 않는다. 뒤로 · 앞으로는 스트림에 그런 말이 없어 두지 않는다.
 */
const NOTICE = "에이전트와 이 대화를 보는 사람이 함께 쓰는 브라우저예요. 여기서 로그인하면 그 계정을 모두 함께 써요.";

const CONSOLE_LABELS = { title: "콘솔", empty: "아직 기록이 없어요." };

/** 화면 자리에 겹쳐 서는 것. 열리는 중 · 첫 프레임을 기다리는 중 · 닫혔거나 켤 수 없는 까닭 */
function Overlay({ phase, frames, onReconnect }: { readonly phase: StreamPhase; readonly frames: number; readonly onReconnect: () => void })
{
    if (phase.kind === "opening" || (phase.kind === "live" && frames === 0))
    {
        return (
            <div className="absolute inset-0 flex items-center justify-center gap-2 text-[length:var(--ui-text-sm)] text-muted-foreground">
                <Spinner aria-hidden />
                {phase.kind === "opening" ? "브라우저를 켜는 중이에요. 처음이면 1분쯤 걸려요." : "화면을 기다리는 중이에요."}
            </div>
        );
    }

    if (phase.kind === "live")
    {
        return null;
    }

    return (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-background/80 px-6 text-center text-[length:var(--ui-text-sm)]">
            <p className="text-muted-foreground">{phase.reason}</p>
            {phase.kind === "unavailable"
                ? null
                : (
                    <Button variant="outline" size="sm" onClick={onReconnect}>
                        <RefreshCw data-icon="inline-start" aria-hidden />
                        다시 연결하기
                    </Button>
                )}
        </div>
    );
}

export function BrowserPanel({ sessionId }: { readonly sessionId: string })
{
    const stream = useBrowserStream(sessionId);
    const [navigating, setNavigating] = useState(false);
    const [notice, setNotice] = useState<string | null>(null);
    const usable = stream.phase.kind !== "unavailable";
    const logs = useMemo<ReadonlyArray<WebPreviewLog>>(
        () => stream.logs.map((line) => ({ level: line.level, message: line.message, timestamp: new Date(line.timestamp) })),
        [stream.logs],
    );

    const onPointer = (eventType: "mousePressed" | "mouseReleased" | "mouseMoved") => (event: PointerEvent<HTMLCanvasElement>): void =>
    {
        const point = stream.pointOf(event);

        if (point === undefined)
        {
            return;
        }

        if (eventType === "mousePressed")
        {
            event.currentTarget.focus();
            event.currentTarget.setPointerCapture(event.pointerId);
        }

        stream.send(mouseInput(eventType, point, event.button, eventType === "mouseMoved" ? 0 : Math.max(1, event.detail), event));
    };

    const onWheel = (event: WheelEvent<HTMLCanvasElement>): void =>
    {
        const point = stream.pointOf(event);

        if (point !== undefined)
        {
            stream.send(wheelInput(point, event.deltaX, event.deltaY, event));
        }
    };

    const onKey = (eventType: "keyDown" | "keyUp") => (event: KeyboardEvent<HTMLCanvasElement>): void =>
    {
        // Tab 과 화살표 · 글자 키가 창이 아니라 자리의 브라우저로 가게 막는다. Escape 는 곁칸을 빠져나가게 둔다
        if (event.key === "Escape")
        {
            return;
        }

        event.preventDefault();
        stream.send(keyInput(eventType, event));
    };

    const navigate = async (typed: string): Promise<void> =>
    {
        if (typed.trim() === "" || navigating)
        {
            return;
        }

        setNotice(null);

        // ⚠ 아직 이어지지 않았으면(열리는 중 · 끊김 · 실패) 따로 보내지 않고 주소를 다시 잇기에 싣는다. 열리는 중이면 앞선 열기는 답만 버리고,
        //    두 열기는 커널이 자리마다 줄 세워 설치는 한 번만 돈다
        if (stream.phase.kind !== "live")
        {
            stream.reconnect(addressOf(typed));

            return;
        }

        setNavigating(true);

        const sent = await openBrowser(sessionId, addressOf(typed));

        setNavigating(false);

        if (!sent.ok)
        {
            setNotice(sent.error);
        }
        else if (sent.value.kind === "unavailable")
        {
            stream.reconnect();
        }
    };

    return (
        <WebPreview
            data-slot="browser-panel"
            url={stream.current}
            onUrlChange={(typed) => void navigate(typed)}
            className="h-full min-h-0 rounded-none border-0 bg-transparent"
        >
            <WebPreviewNavigation className="shrink-0 border-border px-2 py-1.5">
                <WebPreviewNavigationButton
                    tooltip="새로고침"
                    disabled={!usable || navigating || stream.current === ""}
                    onClick={() => void navigate(stream.current)}
                >
                    {navigating ? <Spinner aria-label="페이지를 여는 중" /> : <RefreshCw aria-hidden />}
                </WebPreviewNavigationButton>
                <WebPreviewUrl aria-label="주소" placeholder="https://" disabled={!usable} />
                <WebPreviewNavigationButton
                    tooltip="새 탭으로 열기"
                    disabled={!openableInTab(stream.current)}
                    onClick={() => window.open(stream.current, "_blank", "noopener,noreferrer")}
                >
                    <ExternalLink aria-hidden />
                </WebPreviewNavigationButton>
            </WebPreviewNavigation>
            <p role="note" className="flex shrink-0 items-start gap-2 border-b border-border bg-muted/40 px-3 py-2 text-[length:var(--ui-text-xs)] text-muted-foreground">
                <Info className="mt-px size-3.5 shrink-0" aria-hidden />
                {NOTICE}
            </p>
            {notice === null ? null : <div className="shrink-0 border-b border-border px-3 py-2"><ErrorText size="sm">{notice}</ErrorText></div>}
            <WebPreviewBody loading={<Overlay phase={stream.phase} frames={stream.frames} onReconnect={() => stream.reconnect()} />}>
                <canvas
                    ref={stream.canvas}
                    aria-label="에이전트의 브라우저 화면"
                    data-frames={stream.frames}
                    tabIndex={0}
                    className="h-full w-full touch-none bg-muted/20 object-contain outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onPointerDown={onPointer("mousePressed")}
                    onPointerUp={onPointer("mouseReleased")}
                    onPointerMove={onPointer("mouseMoved")}
                    onWheel={onWheel}
                    onKeyDown={onKey("keyDown")}
                    onKeyUp={onKey("keyUp")}
                    onContextMenu={(event) => event.preventDefault()}
                />
            </WebPreviewBody>
            <WebPreviewConsole logs={logs} labels={CONSOLE_LABELS} formatTime={consoleClock} />
        </WebPreview>
    );
}
