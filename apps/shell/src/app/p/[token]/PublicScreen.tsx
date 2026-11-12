"use client";

import { use, useEffect, useState, type ReactNode } from "react";

import { PageHeader } from "@os-playground/blocks/page-header";

import { SHARED_FRAME_HEIGHT, SharedWidgetFrame } from "@/components/apps/SharedWidgetFrame";
import { WIDGET_LABELS } from "@/components/apps/labels";
import { ErrorText } from "@/components/screen/ErrorText";
import type { WidgetSandbox } from "@/lib/appsApi";
import { monthDay } from "@/lib/format";
import { openPublicShare, type PublicShareView } from "@/lib/sharesApi";

/**
 * 공개 링크로 연 공유한 화면(3b): 앱 이름 · 「11월 10일에 공유한 모습이에요. 보기만 할 수 있어요.」 · 화면.
 *
 * ⚠ 조직 · 사람 이름을 싣지 않는다(사람이 「앱 이름과 날짜만」을 선택했다). 셸의 사이드바 없이 선다.
 * ⚠ 화면 하나의 번호(`frameId`)는 고정한 값이다. 조직 안의 화면 번호를 조직 밖에 흘리지 않는다.
 */
const LABELS = WIDGET_LABELS.share;

const PUBLIC_FRAME_ID = "shared";

type Loaded = { readonly kind: "loading" } | { readonly kind: "missing" } | { readonly kind: "ready"; readonly share: PublicShareView; readonly sandbox: WidgetSandbox };

function PublicBody({ children }: { readonly children: ReactNode })
{
    return <main className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col gap-6 px-6 py-8">{children}</main>;
}

export function PublicScreen({ params }: { readonly params: Promise<{ token: string }> })
{
    const { token } = use(params);
    const [loaded, setLoaded] = useState<Loaded>({ kind: "loading" });

    useEffect(() =>
    {
        let alive = true;

        void openPublicShare(token).then((got) =>
        {
            if (alive)
            {
                setLoaded(got.ok ? { kind: "ready", ...got.value } : { kind: "missing" });
            }
        });

        return () =>
        {
            alive = false;
        };
    }, [token]);

    if (loaded.kind === "loading")
    {
        return <PublicScreenPending />;
    }

    if (loaded.kind === "missing")
    {
        return (
            <PublicBody>
                <PageHeader title={LABELS.page} />
                <ErrorText>{LABELS.missing}</ErrorText>
            </PublicBody>
        );
    }

    const { share, sandbox } = loaded;

    return (
        <PublicBody>
            <PageHeader title={share.appName} />
            <div data-slot="public-screen" className="flex flex-col gap-3">
                <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{LABELS.publicNote(monthDay(share.sharedAt))}</p>
                <SharedWidgetFrame snapshot={share.snapshot} frameId={PUBLIC_FRAME_ID} sandbox={sandbox} />
            </div>
        </PublicBody>
    );
}

/** 기다리는 얼굴. 채운 화면과 같은 줄(제목 · 설명 한 줄 · 처음 높이의 화면 상자)이 서고 값 자리만 막대다 */
export function PublicScreenPending()
{
    return (
        <div aria-busy>
            <PublicBody>
                <PageHeader loading />
                <div className="flex flex-col gap-3" aria-hidden>
                    <p className="h-[1lh] w-80 max-w-full rounded bg-muted text-[length:var(--ui-text-sm)]" />
                    <div className="rounded-lg border border-border bg-muted/40" style={{ height: SHARED_FRAME_HEIGHT }} />
                </div>
            </PublicBody>
        </div>
    );
}
