"use client";

import { useEffect, useState, useTransition } from "react";

import { Button } from "@os-playground/ui/components/button";
import { Input } from "@os-playground/ui/components/input";

import { publishShareAction, unpublishShareAction } from "@/app/(app)/_lib/shareActions";
import { ErrorText } from "@/components/screen/ErrorText";
import { fetchSharePolicy } from "@/lib/orgApi";
import { paths } from "@/lib/paths";
import type { WidgetShareView } from "@/lib/sharesApi";

import { WIDGET_LABELS } from "./labels";

/**
 * 공유 대화 상자의 공개 링크 칸(2026-11-10, 3b). 조직에 공유한 뒤에만 선다.
 *
 * | 처지 | 서는 것 |
 * |---|---|
 * | 꺼져 있다 | 안내와 「공개 링크 만들기」. DM · 비공개 채널의 화면이면 확인 안내와 「그래도 공개하기」 |
 * | 방금 만들었다 | 링크 칸 · 「링크 복사하기」 · 「이 링크는 지금만 보여요.」 · 「공개 링크 끄기」 |
 * | 켜져 있다(링크는 모른다) | 「공개 링크가 켜져 있어요.」 · 「새 링크 만들기」 · 「공개 링크 끄기」 |
 * | 조직이 막았다(7단계) | 「이 조직에서는 공개 링크를 쓸 수 없어요.」와 다음 걸음(구성원은 소유자에게 청하기, 소유자는 조직 설정). 만들기 단추는 서지 않는다 |
 *
 * ⚠ DB 에는 키의 해시만 있어 링크는 만든 답에만 실린다. 대화 상자를 닫으면 링크는 다시 보이지 않는다.
 * ⚠ 켜기 · 끄기는 Server Action 이다(2026-11-12). 만든 직후에만 보이는 링크는 액션의 답으로 받아 이 칸의 상태에만 둔다. 공유 정책은 대화 상자를 연 뒤 읽는다.
 */
const LABELS = WIDGET_LABELS.publicLink;

export function PublicLink({ share, onChange }: { readonly share: WidgetShareView; readonly onChange: (share: WidgetShareView) => void })
{
    const [token, setToken] = useState<string | null>(null);
    const [widen, setWiden] = useState(false);
    const [busy, startTransition] = useTransition();
    const [copied, setCopied] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [blocked, setBlocked] = useState(false);
    const [owner, setOwner] = useState(false);

    useEffect(() =>
    {
        void fetchSharePolicy().then((sent) =>
        {
            setBlocked(sent.ok && !sent.value.publicLinks);
            setOwner(sent.ok && sent.value.canChange);
        });
    }, []);

    const publish = (confirm: boolean): void =>
    {
        startTransition(async () =>
        {
            const got = await publishShareAction(share.id, confirm);

            setCopied(false);

            if (got.ok)
            {
                setError(null);
                setWiden(false);
                setToken(got.value.token);
                onChange(got.value.share);

                return;
            }

            if (got.publicLinksOff === true)
            {
                setError(null);
                setWiden(false);
                setBlocked(true);

                return;
            }

            if (got.needsConfirm === true)
            {
                setError(null);
                setWiden(true);

                return;
            }

            setError(got.error);
        });
    };

    const unpublish = (): void =>
    {
        startTransition(async () =>
        {
            const got = await unpublishShareAction(share.id);

            if (got.ok)
            {
                setError(null);
                setToken(null);
                onChange(got.value);

                return;
            }

            setError(got.error);
        });
    };

    const on = share.publicSince !== undefined;
    const off = blocked && !on;
    const link = token === null ? "" : `${window.location.origin}${paths.publicWidget(token)}`;

    return (
        <section data-slot="public-link" aria-label={LABELS.heading} className="flex flex-col gap-2 border-t border-border pt-3">
            <h3 className="text-[length:var(--ui-text-sm)] font-medium">{LABELS.heading}</h3>
            <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{off ? `${LABELS.blocked} ${owner ? LABELS.blockedOwner : LABELS.blockedMember}` : on && token === null ? LABELS.on : LABELS.body}</p>
            {on && token === null ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{LABELS.renewNote}</p> : null}
            {on && token !== null
                ? (
                    <>
                        <div className="flex items-center gap-2">
                            <Input aria-label={LABELS.link} readOnly value={link} onFocus={(event) => event.currentTarget.select()} />
                            <Button
                                type="button"
                                variant="outline"
                                aria-label={LABELS.copy}
                                onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true), () => setCopied(false))}
                            >
                                {copied ? WIDGET_LABELS.share.copied : WIDGET_LABELS.share.copy}
                            </Button>
                        </div>
                        <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{LABELS.once}</p>
                    </>
                )
                : null}
            {widen ? <p role="status" data-slot="public-widen" className="rounded-md bg-muted/60 px-3 py-2 text-[length:var(--ui-text-sm)]">{LABELS.widen}</p> : null}
            {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
            <div className="flex flex-wrap gap-2">
                {on
                    ? (
                        <>
                            {token === null ? <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => publish(true)}>{LABELS.renew}</Button> : null}
                            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={unpublish}>{LABELS.off}</Button>
                        </>
                    )
                    : off ? null : <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => publish(widen)}>{widen ? LABELS.confirm : LABELS.create}</Button>}
            </div>
        </section>
    );
}
