"use client";

import { useState } from "react";

import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Input } from "@os-playground/ui/components/input";

import { ErrorText } from "@/components/screen/ErrorText";
import { paths } from "@/lib/paths";
import { myShare, revokeShare, shareWidget, type WidgetShareView } from "@/lib/sharesApi";

import { WIDGET_LABELS } from "./labels";

/**
 * 틀의 「공유」(2026-11-10, 3a). 화면 하나를 지금 모습 그대로 조직에 공유하고, 링크를 복사하고, 지금 모습으로 다시 공유하거나 거둔다.
 *
 * ⚠ DM · 비공개 채널의 화면이면 창구가 확인을 청하고(`needsConfirm`), 「이 대화를 볼 수 없는 사람도 이 화면을 보게 돼요.」를 세운 뒤 「그래도 공유하기」로 보낸다.
 * ⚠ 세션 없는 무대(드라이브에서 연 화면)에는 서지 않는다. 공유는 대화 안의 화면에서만 한다.
 */
const LABELS = WIDGET_LABELS.share;

type Shown = { readonly kind: "loading" } | { readonly kind: "none"; readonly widen: boolean } | { readonly kind: "shared"; readonly share: WidgetShareView };

export function ShareWidget({ sessionId, toolUseId }: { readonly sessionId: string; readonly toolUseId: string })
{
    const [open, setOpen] = useState(false);
    const [shown, setShown] = useState<Shown>({ kind: "loading" });
    const [busy, setBusy] = useState(false);
    const [copied, setCopied] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const load = async (): Promise<void> =>
    {
        setShown({ kind: "loading" });
        setError(null);
        setCopied(false);

        const got = await myShare(sessionId, toolUseId);

        if (!got.ok)
        {
            setError(got.error);
            setShown({ kind: "none", widen: false });

            return;
        }

        setShown(got.value === null ? { kind: "none", widen: false } : { kind: "shared", share: got.value });
    };

    const share = async (confirm: boolean): Promise<void> =>
    {
        setBusy(true);

        const got = await shareWidget(sessionId, toolUseId, confirm);

        setBusy(false);

        if (got.ok)
        {
            setError(null);
            setShown({ kind: "shared", share: got.value });

            return;
        }

        if (got.needsConfirm === true)
        {
            setError(null);
            setShown({ kind: "none", widen: true });

            return;
        }

        setError(got.error);
    };

    const revoke = async (id: string): Promise<void> =>
    {
        setBusy(true);

        const got = await revokeShare(id);

        setBusy(false);

        if (got.ok)
        {
            setError(null);
            setShown({ kind: "none", widen: false });

            return;
        }

        setError(got.error);
    };

    const link = shown.kind === "shared" ? `${window.location.origin}${paths.sharedWidget(shown.share.id)}` : "";

    return (
        <>
            <Button
                variant="ghost"
                size="xs"
                onClick={() =>
                {
                    setOpen(true);
                    void load();
                }}
            >
                {LABELS.open}
            </Button>
            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent data-slot="widget-share">
                    <DialogHeader>
                        <DialogTitle>{LABELS.title}</DialogTitle>
                        <DialogDescription>{LABELS.body}</DialogDescription>
                    </DialogHeader>
                    {shown.kind === "shared"
                        ? (
                            <div className="flex items-center gap-2">
                                <Input aria-label={LABELS.link} readOnly value={link} onFocus={(event) => event.currentTarget.select()} />
                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true), () => setCopied(false))}
                                >
                                    {copied ? LABELS.copied : LABELS.copy}
                                </Button>
                            </div>
                        )
                        : null}
                    {shown.kind === "none" && shown.widen ? <p role="alert" className="text-[length:var(--ui-text-sm)] text-destructive">{LABELS.widen}</p> : null}
                    {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
                    <DialogFooter>
                        {shown.kind === "shared"
                            ? (
                                <>
                                    <Button type="button" variant="ghost" disabled={busy} onClick={() => void revoke(shown.share.id)}>{LABELS.revoke}</Button>
                                    <Button type="button" variant="outline" disabled={busy} onClick={() => void share(true)}>{LABELS.refresh}</Button>
                                </>
                            )
                            : (
                                <>
                                    <Button type="button" variant="ghost" onClick={() => setOpen(false)}>{LABELS.close}</Button>
                                    <Button type="button" disabled={busy || shown.kind === "loading"} onClick={() => void share(shown.kind === "none" && shown.widen)}>
                                        {shown.kind === "none" && shown.widen ? LABELS.confirm : LABELS.submit}
                                    </Button>
                                </>
                            )}
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}
