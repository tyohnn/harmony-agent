"use client";

import { use, useEffect, useState } from "react";

import { SharedWidgetFrame } from "@/components/apps/SharedWidgetFrame";
import { WIDGET_LABELS } from "@/components/apps/labels";
import { ErrorText } from "@/components/screen/ErrorText";
import { ScreenFrame, ScreenPending } from "@/components/screen/ScreenFrame";
import type { WidgetSandbox } from "@/lib/appsApi";
import { openShare, type WidgetShareView } from "@/lib/sharesApi";

/**
 * 공유한 앱 화면의 쪽(2026-11-10, 3a): 앱 이름 · 공유한 사람과 때 · 「공유한 때의 모습이에요. 보기만 할 수 있어요.」 · 화면.
 *
 * ⚠ 볼 수 없는 공유(다른 조직 · 거둔 공유)는 창구가 404 로 답하고 화면은 「공유한 화면을 찾을 수 없어요.」 한 줄이다.
 */
const LABELS = WIDGET_LABELS.share;

type Loaded = { readonly kind: "loading" } | { readonly kind: "missing"; readonly error: string } | { readonly kind: "ready"; readonly share: WidgetShareView; readonly sandbox: WidgetSandbox };

const sharedAt = (iso: string): string => new Date(iso).toLocaleString("ko-KR", { dateStyle: "medium", timeStyle: "short" });

export function SharedScreen({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = use(params);
    const [loaded, setLoaded] = useState<Loaded>({ kind: "loading" });

    useEffect(() =>
    {
        let alive = true;

        void openShare(id).then((got) =>
        {
            if (alive)
            {
                setLoaded(got.ok ? { kind: "ready", ...got.value } : { kind: "missing", error: got.error });
            }
        });

        return () =>
        {
            alive = false;
        };
    }, [id]);

    if (loaded.kind === "loading")
    {
        return <SharedScreenPending />;
    }

    if (loaded.kind === "missing")
    {
        return (
            <ScreenFrame title={WIDGET_LABELS.share.open}>
                <ErrorText>{LABELS.missing}</ErrorText>
            </ScreenFrame>
        );
    }

    const { share, sandbox } = loaded;

    return (
        <ScreenFrame title={share.snapshot.appName}>
            <div data-slot="shared-screen" className="flex flex-col gap-3">
                <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{LABELS.by(share.createdByName, sharedAt(share.updatedAt))} · {LABELS.note}</p>
                <SharedWidgetFrame share={share} sandbox={sandbox} />
            </div>
        </ScreenFrame>
    );
}

export function SharedScreenPending()
{
    return (
        <ScreenPending>
            <div className="h-40 rounded-lg border border-border bg-muted/40" />
        </ScreenPending>
    );
}
