"use client";

import { useState, useTransition } from "react";

import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Input } from "@os-playground/ui/components/input";

import { revokeShareAction, shareWidgetAction } from "@/app/(app)/_lib/shareActions";
import { ErrorText } from "@/components/screen/ErrorText";
import { paths } from "@/lib/paths";
import { myShare, type WidgetShareView } from "@/lib/sharesApi";

import { WIDGET_LABELS } from "./labels";
import { PublicLink } from "./PublicLink";

/**
 * 프레임의 「공유」(2026-11-10, 3a). 화면 하나를 지금 모습 그대로 조직에 공유하고, 링크를 복사하고, 다시 공유해 지금 모습으로 바꾸거나 끝낸다.
 *
 * ⚠ DM · 비공개 채널의 화면이면 창구가 확인을 청하고(`needsConfirm`), 「이 세션을 볼 수 없는 조직 멤버도 이 화면을 볼 수 있어요.」를 안내로 세운 뒤
 *    「그래도 공유하기」로 보낸다. 실패가 아니라 확인이라 오류색을 쓰지 않는다.
 * ⚠ 조직에 공유한 뒤에는 공개 링크 칸(`PublicLink`, 3b)이 선다.
 * ⚠ 세션 없는 무대(드라이브에서 연 화면)에는 서지 않는다. 공유는 대화 안의 화면에서만 한다.
 * ⚠ 공유 · 다시 공유 · 거두기는 Server Action 이다(2026-11-12). 공유했는지는 대화 상자를 연 뒤 읽고, 대화 상자의 상태는 액션의 답으로 맞춘다.
 */
const LABELS = WIDGET_LABELS.share;

type Shown = { readonly kind: "loading" } | { readonly kind: "none"; readonly widen: boolean } | { readonly kind: "shared"; readonly share: WidgetShareView };

export function ShareWidget({ sessionId, toolUseId }: { readonly sessionId: string; readonly toolUseId: string })
{
    const [open, setOpen] = useState(false);
    const [shown, setShown] = useState<Shown>({ kind: "loading" });
    const [busy, startTransition] = useTransition();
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

    const share = (confirm: boolean): void =>
    {
        startTransition(async () =>
        {
            const got = await shareWidgetAction(sessionId, toolUseId, confirm);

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
        });
    };

    const revoke = (id: string): void =>
    {
        startTransition(async () =>
        {
            const got = await revokeShareAction(id, false);

            if (got.ok)
            {
                setError(null);
                setShown({ kind: "none", widen: false });

                return;
            }

            setError(got.error);
        });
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
                    {shown.kind === "shared" ? <p role="status" className="text-[length:var(--ui-text-sm)]">{LABELS.shared}</p> : null}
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
                    {shown.kind === "shared" && shown.share.publicSince !== undefined ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{LABELS.refreshPublic}</p> : null}
                    {shown.kind === "shared" ? <PublicLink share={shown.share} onChange={(share) => setShown({ kind: "shared", share })} /> : null}
                    {shown.kind === "none" && shown.widen ? <p role="status" data-slot="share-widen" className="rounded-md bg-muted/60 px-3 py-2 text-[length:var(--ui-text-sm)]">{LABELS.widen}</p> : null}
                    {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
                    <DialogFooter>
                        {shown.kind === "shared"
                            ? (
                                <>
                                    <Button type="button" variant="ghost" disabled={busy} onClick={() => revoke(shown.share.id)}>{LABELS.revoke}</Button>
                                    <Button type="button" variant="outline" disabled={busy} onClick={() => share(true)}>{LABELS.refresh}</Button>
                                    <Button type="button" onClick={() => setOpen(false)}>{LABELS.close}</Button>
                                </>
                            )
                            : (
                                <>
                                    <Button type="button" variant="ghost" onClick={() => setOpen(false)}>{LABELS.close}</Button>
                                    <Button type="button" disabled={busy || shown.kind === "loading"} onClick={() => share(shown.kind === "none" && shown.widen)}>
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
