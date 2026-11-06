"use client";

import { useCallback, useEffect, useState } from "react";
import NextLink from "next/link";

import type { SpaceScope } from "@os-playground/agents";
import { Button, buttonVariants } from "@os-playground/ui/components/button";
import { Checkbox } from "@os-playground/ui/components/checkbox";
import { ExternalLink } from "@os-playground/ui/icons";

import { openLink, type LinkChoice, type LinkOpening } from "@/lib/linkApi";
import { paths } from "@/lib/paths";

import { AppWidget } from "../apps/AppWidget";
import { WidgetStage } from "../apps/WidgetStage";

/**
 * 드라이브의 링크 파일 하나를 연 자리(2026-11-06). 열 수 있는 앱이 있으면 그 앱의 화면(대화 안의 앱 화면과 같은 샌드박스 프록시 · 다리)을 세우고,
 * 여럿이면 처음에 고르게 하며, 없으면 창 안의 패널에 샌드박스 iframe 으로 연다.
 *
 * ⚠ **「새 탭으로 열기」는 늘 선다.** 사이트가 다른 사이트 안에 뜨는 것을 막을 수 있고(`X-Frame-Options` · `frame-ancestors`), 창은 그것을 알 수 없다.
 * ⚠ 앱 없는 링크의 iframe 은 링크가 창과 같은 출처면 `allow-same-origin` 을 주지 않는다. 같은 출처의 문서가 스크립트와 함께 서면 샌드박스를 벗어난다.
 * ⚠ 화면의 무대는 세션 없는 무대다(`WidgetStage` 에 세션을 주지 않는다). 화면이 부르는 도구 · 목록 · 틀은 여는 사람의 연결로 간다.
 * ⚠ `file` 이면 링크가 아닌 드라이브 파일을 형식으로 연다(2026-11-06). 주소 줄과 「새 탭으로 열기」는 없고(주소가 아니라 파일의 경로다), 열 수 있는 앱이 없으면 패널 대신 그렇다고 알린다.
 * ⚠ 「항상 이 앱으로 열기」는 처음부터 켜져 있다. 끄고 고르면 이번에만 그 앱으로 연다. 「다른 앱으로 열기」는 기억을 지우고 다시 고르게 한다.
 */
type State = { readonly kind: "loading" } | { readonly kind: "error"; readonly error: string } | LinkOpening;

/**
 * ⚠ 양식은 막는다(`allow-forms` 없음, 보안 리뷰 2026-11-06). 링크 파일은 에이전트와 앱도 쓰므로, 창 안에 뜬 바깥 쪽이 「다시 로그인하세요」 같은 양식으로
 *    사람을 속이지 못하게 한다. 양식을 써야 하는 사이트는 「새 탭으로 열기」로 연다. 패널 위에는 바깥 사이트의 출처 띠가 늘 선다.
 */
const FRAME_SANDBOX = "allow-scripts allow-popups";

const hostOf = (url: string): string =>
{
    try
    {
        return new URL(url).host;
    }
    catch
    {
        return url;
    }
};

const sameOrigin = (url: string): boolean =>
{
    try
    {
        return new URL(url).origin === window.location.origin;
    }
    catch
    {
        return true;
    }
};

export function LinkView({ space, path, file = false }: { readonly space: SpaceScope; readonly path: string; readonly file?: boolean })
{
    const [state, setState] = useState<State>({ kind: "loading" });
    const [always, setAlways] = useState(true);

    const open = useCallback(async (choice: LinkChoice = {}): Promise<void> =>
    {
        setState({ kind: "loading" });

        const sent = await openLink(space, path, choice);

        setState(sent.ok ? sent.value : { kind: "error", error: sent.error });
    }, [space, path]);

    useEffect(() =>
    {
        void open();
    }, [open]);

    const url = !file && "link" in state ? state.link.url : undefined;
    const note = "text-[length:var(--ui-text-sm)] text-muted-foreground";

    return (
        <div aria-label="파일 내용" data-slot="drive-link" data-state={state.kind} className="flex min-h-0 flex-1 flex-col gap-3">
            {url === undefined
                ? null
                : (
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="min-w-0 flex-1 truncate font-mono text-[length:var(--ui-text-sm)]">{url}</span>
                        {state.kind === "opened" ? <Button variant="ghost" size="sm" onClick={() => void open({ ask: true })}>다른 앱으로 열기</Button> : null}
                        <a className={buttonVariants({ variant: "outline", size: "sm" })} href={url} target="_blank" rel="noopener noreferrer">
                            <ExternalLink data-icon="inline-start" aria-hidden />새 탭으로 열기
                        </a>
                    </div>
                )}

            {file && state.kind === "opened"
                ? <div className="flex justify-end"><Button variant="ghost" size="sm" onClick={() => void open({ ask: true })}>다른 앱으로 열기</Button></div>
                : null}

            {state.kind === "loading" ? <div className="min-h-32" /> : null}
            {state.kind === "error" ? <p role="alert" className="text-destructive">{state.error}</p> : null}

            {state.kind === "choose"
                ? (
                    <div role="group" aria-label="앱 고르기" className="flex flex-col gap-3">
                        <p className="font-medium">어느 앱으로 열까요?</p>
                        <ul className="flex flex-wrap gap-2">
                            {state.openers.map((opener) => (
                                <li key={opener.appId}>
                                    <Button variant="outline" onClick={() => void open({ appId: opener.appId, remember: always })}>{opener.name}</Button>
                                </li>
                            ))}
                        </ul>
                        <label className="flex items-center gap-2 text-[length:var(--ui-text-sm)]">
                            <Checkbox checked={always} onCheckedChange={(on) => setAlways(on)} />
                            항상 이 앱으로 열기
                        </label>
                        <p className={note}>고른 앱은 <NextLink className="underline underline-offset-2" href={paths.linkDefaults()}>기본 앱</NextLink>에서 지울 수 있어요.</p>
                    </div>
                )
                : null}

            {state.kind === "connect"
                ? (
                    <div className="flex flex-wrap items-center gap-2">
                        <p className={note}>{state.opener.name}에 연결하면 이 {file ? "파일" : "링크"}을 열 수 있어요.</p>
                        <Button variant="outline" size="sm" render={<NextLink href={paths.myConnections()} />}>내 연결 열기</Button>
                    </div>
                )
                : null}

            {state.kind === "failed" ? <p role="alert" className={note}>{file ? state.error.replace("링크를 열", "파일을 열").replace("이 링크를", "이 파일을").replace("새 탭으로 열어 주세요.", "미리 보기와 받기로 볼 수 있어요.") : state.error}</p> : null}

            {state.kind === "opened"
                ? (
                    <WidgetStage key={`${state.opener.appId}:${path}`}>
                        <AppWidget toolUseId={`link:${path}`} widget={state.widget} inputPartial={false} />
                    </WidgetStage>
                )
                : null}

            {file && state.kind === "none" ? <p role="note" className={note}>이 형식의 파일을 열 수 있는 앱이 없어요. 앱의 설정에서 「드라이브 링크 열기」를 허용했는지 확인해 주세요. 지금은 「미리 보기」와 「받기」로 볼 수 있어요.</p> : null}

            {!file && state.kind === "none"
                ? (
                    <div className="-mx-4 flex flex-col gap-1">
                        <p role="note" className={`${note} px-4`}>바깥 사이트 · {hostOf(state.link.url)} · 로그인이나 입력은 새 탭에서 해 주세요.</p>
                        <iframe
                            src={state.link.url}
                            title={`${state.link.title ?? state.link.url} 미리 보기`}
                            sandbox={sameOrigin(state.link.url) ? FRAME_SANDBOX : `${FRAME_SANDBOX} allow-same-origin`}
                            referrerPolicy="no-referrer"
                            className="h-[70vh] min-h-96 w-full border-0 bg-muted"
                        />
                        <p className={`${note} px-4`}>비어 보이면 새 탭으로 열어 주세요.</p>
                    </div>
                )
                : null}
        </div>
    );
}
