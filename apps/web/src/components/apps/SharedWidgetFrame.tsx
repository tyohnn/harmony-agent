"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";

import { cspOf, openAiGlobals, readAction, resourceReady, SANDBOX_PROXY_READY, SHARED_VIEW_SANDBOX, type WidgetSnapshot } from "@os-playground/apps";

import type { WidgetSandbox } from "@/lib/appsApi";

import type { FrameSnapshot } from "./frameSync";
import { LinkConfirm } from "./LinkConfirm";
import { widgetDocument } from "./openaiShim";
import { runSharedAction, type SharedLive } from "./sharedActions";
import { INLINE_MAX } from "./widgetActions";

/**
 * 공유한 앱 화면 하나(2026-11-10, 3a). 대화의 무대(`WidgetStage`) 없이 복사본만으로 선다. 조직 안 공유(`/shared/[id]`)와 공개 링크(`/p/[token]`, 3b)가 함께 쓴다.
 *
 * ⚠ **화면은 대화 안과 같은 샌드박스 프록시(다른 출처)에 선다.** 프록시 주소는 서버가 이 창의 출처를 부모로 서명해 주고, 창은 그 출처에서 온 메시지만 듣는다.
 * ⚠ **보기만 한다.** 양식은 sandbox 에서 닫는다(`SHARED_VIEW_SANDBOX`). 다리는 `sharedActions.ts` 가 받고, 도구 호출 · 상태 저장 · 말 보내기 · 파일 업로드는 거절한다. 앱 서버를 호출하지 않는다.
 * ⚠ 문서는 한 번만 짓는다. 테마가 바뀌어도 다시 짓지 않는다(복사본이라 바뀔 값이 없다).
 */
const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

const themeNow = (): "light" | "dark" => (document.documentElement.classList.contains("dark") ? "dark" : "light");

const localeNow = (): string => (navigator.language === "" ? "ko-KR" : navigator.language);

/** 화면이 높이를 알리기 전의 높이. 기다리는 얼굴(`SharedScreenPending`)도 이 높이로 선다 */
export const SHARED_FRAME_HEIGHT = 240;

/** `frameId` 는 화면에 알릴 화면 하나의 번호다. 공개 링크는 조직 안의 번호를 흘리지 않게 고정한 값을 넘긴다 */
export function SharedWidgetFrame({ snapshot, frameId, sandbox }: { readonly snapshot: WidgetSnapshot; readonly frameId: string; readonly sandbox: WidgetSandbox })
{
    const frame = useRef<HTMLIFrameElement>(null);
    const live = useRef<SharedLive>({ initialized: false });
    const delivered = useRef(false);
    const [doc, setDoc] = useState<string | null>(null);
    const [height, setHeight] = useState(SHARED_FRAME_HEIGHT);
    const [asking, setAsking] = useState<{ readonly url: string; readonly done: (open: boolean) => void } | null>(null);

    const snapshotNow = (): FrameSnapshot => ({
        theme: themeNow(),
        place: "inline",
        maxHeight: INLINE_MAX,
        state: snapshot.state,
        input: snapshot.input,
        inputPartial: false,
        ...(isRecord(snapshot.result) ? { result: snapshot.result } : {}),
    });

    useEffect(() =>
    {
        const globals = openAiGlobals({ input: snapshot.input, result: isRecord(snapshot.result) ? snapshot.result : {}, state: snapshot.state, theme: themeNow(), displayMode: "inline", maxHeight: INLINE_MAX, locale: localeNow() });

        setDoc(widgetDocument(snapshot.resource.html, cspOf(snapshot.resource.meta), globals));
    }, [snapshot]);

    const post = (message: unknown): void => frame.current?.contentWindow?.postMessage(message, sandbox.origin);

    const handle = useEffectEvent(async (data: unknown): Promise<void> =>
    {
        if (isRecord(data) && data.method === SANDBOX_PROXY_READY)
        {
            if (!delivered.current && doc !== null)
            {
                delivered.current = true;
                post(resourceReady(doc, sandbox.permissions, SHARED_VIEW_SANDBOX));
            }

            return;
        }

        const action = readAction(data);

        if (action !== undefined)
        {
            await runSharedAction(action, {
                post,
                live: live.current,
                toolUseId: frameId,
                tool: snapshot.tool,
                meta: snapshot.resource.meta,
                permissions: sandbox.permissions,
                theme: themeNow(),
                locale: localeNow(),
                snapshot: snapshotNow(),
                setHeight,
                confirmLink: (url) => new Promise((resolve) => setAsking({ url, done: resolve })),
            });
        }
    });

    useEffect(() =>
    {
        const listener = (event: MessageEvent): void =>
        {
            if (event.source === frame.current?.contentWindow && event.origin === sandbox.origin)
            {
                void handle(event.data);
            }
        };

        window.addEventListener("message", listener);

        return () => window.removeEventListener("message", listener);
    }, [sandbox.origin]);

    if (doc === null)
    {
        return <div className="rounded-lg border border-border bg-muted/40" style={{ height: SHARED_FRAME_HEIGHT }} />;
    }

    const framed = sandbox.prefersBorder !== false;

    return (
        <>
            <iframe
                ref={frame}
                title={snapshot.appName}
                src={sandbox.url}
                sandbox={SHARED_VIEW_SANDBOX}
                {...(sandbox.allow === "" ? {} : { allow: sandbox.allow })}
                data-slot="shared-widget"
                className={framed ? "w-full rounded-lg border border-border bg-card" : "w-full"}
                style={{ height }}
            />
            {asking === null
                ? null
                : (
                    <LinkConfirm
                        appName={snapshot.appName}
                        url={asking.url}
                        onDone={(open) =>
                        {
                            asking.done(open);
                            setAsking(null);
                        }}
                    />
                )}
        </>
    );
}
