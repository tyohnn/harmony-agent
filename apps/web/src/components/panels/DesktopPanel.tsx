"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Spinner } from "@os-playground/ui/components/spinner";
import { RefreshCw } from "@os-playground/ui/icons";

import { desktopClosedReason, desktopHello, openDesktop } from "@/lib/desktopApi";

/**
 * 「데스크톱」 사이드 패널(2026-11-23). 세션의 자리(고용한 에이전트 × 자리)의 샌드박스에 뜬 가상 화면을 VNC(noVNC)로 비춘다.
 *
 * ⚠ **보는 사람은 보기만 한다**(사람의 결정). 그 세션의 실행 주체가 아니면 noVNC 를 보기만 하는 모드로 띄우고 「보기만」 배지를 단다.
 *    진짜로 막는 것은 문지기다(`packages/kernel/src/runner/rfb-filter.ts`). 이 모드는 사람이 누르는 일이 없다는 것을 보이기만 한다.
 * ⚠ 키는 주소가 아니라 첫 메시지로 보낸다. 보낸 같은 순간에 noVNC 에 소켓을 넘겨야 VNC 의 첫 말(판)을 놓치지 않는다.
 * ⚠ noVNC 는 브라우저에서만 읽는다(모듈이 `window` 를 쓴다). 이펙트 안에서 불러온다.
 */
type Phase =
    | { readonly kind: "opening" }
    | { readonly kind: "live"; readonly control: boolean }
    | { readonly kind: "closed"; readonly reason: string }
    | { readonly kind: "unavailable"; readonly reason: string };

export function DesktopPanel({ sessionId }: { readonly sessionId: string })
{
    const screen = useRef<HTMLDivElement | null>(null);
    const [phase, setPhase] = useState<Phase>({ kind: "opening" });
    const [attempt, setAttempt] = useState(0);
    const reconnect = useCallback(() =>
    {
        setPhase({ kind: "opening" });
        setAttempt((current) => current + 1);
    }, []);

    useEffect(() =>
    {
        let stopped = false;
        let release: (() => void) | undefined;

        void (async () =>
        {
            const [opened, { default: RFB }] = await Promise.all([openDesktop(sessionId), import("@novnc/novnc")]);
            const target = screen.current;

            if (stopped || target === null)
            {
                return;
            }

            if (!opened.ok)
            {
                setPhase({ kind: "closed", reason: opened.error });

                return;
            }

            if (opened.value.kind === "unavailable")
            {
                setPhase({ kind: "unavailable", reason: opened.value.reason });

                return;
            }

            const { url, token, control } = opened.value;
            const socket = new WebSocket(url);
            // 문지기가 닫은 코드. noVNC 의 끊김 알림에는 실리지 않아 소켓에서 받는다
            let closedWith: number | undefined;

            socket.addEventListener("close", (event) =>
            {
                closedWith = event.code;
            });

            socket.binaryType = "arraybuffer";
            socket.addEventListener("open", () =>
            {
                socket.send(desktopHello(token));

                const rfb = new RFB(target, socket, { shared: true });

                rfb.viewOnly = !control;
                rfb.scaleViewport = true;
                rfb.background = "transparent";
                rfb.addEventListener("connect", () => setPhase({ kind: "live", control }));
                rfb.addEventListener("disconnect", () =>
                {
                    if (!stopped)
                    {
                        setPhase({ kind: "closed", reason: desktopClosedReason(closedWith) });
                    }
                });
                release = () => rfb.disconnect();
            }, { once: true });
            // ⚠ 다시 연결한 뒤 지난 소켓의 오류가 늦게 와도 새 연결을 덮지 않는다
            socket.addEventListener("error", () =>
            {
                if (!stopped)
                {
                    setPhase({ kind: "closed", reason: desktopClosedReason(closedWith) });
                }
            }, { once: true });
            release = () => socket.close();
        })();

        return () =>
        {
            stopped = true;
            release?.();
        };
    }, [sessionId, attempt]);

    return (
        <div className="relative flex h-full min-h-0 flex-col">
            {phase.kind === "live" && !phase.control
                ? <div className="flex shrink-0 justify-end border-b px-3 py-2"><Badge variant="secondary">보기만</Badge></div>
                : null}
            <div ref={screen} className="relative min-h-0 flex-1 overflow-hidden bg-muted" aria-label="데스크톱 화면" />
            {phase.kind === "opening"
                ? (
                    <div className="absolute inset-0 flex items-center justify-center gap-2 text-[length:var(--ui-text-sm)] text-muted-foreground">
                        <Spinner aria-hidden />
                        데스크톱에 연결하는 중이에요.
                    </div>
                )
                : null}
            {phase.kind === "closed" || phase.kind === "unavailable"
                ? (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-background/80 px-6 text-center text-[length:var(--ui-text-sm)]">
                        <p className="text-muted-foreground">{phase.reason}</p>
                        <Button variant="outline" size="sm" onClick={reconnect}>
                            <RefreshCw data-icon="inline-start" aria-hidden />
                            다시 연결하기
                        </Button>
                    </div>
                )
                : null}
        </div>
    );
}
