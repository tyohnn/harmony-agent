"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { PendingText } from "@os-playground/blocks/pending";
import { Button } from "@os-playground/ui/components/button";
import { Share } from "@os-playground/ui/icons";

import { ErrorText } from "@/components/screen/ErrorText";
import { monthDay } from "@/lib/format";
import { paths } from "@/lib/paths";
import { listShares, revokeShare, type SharedRowView } from "@/lib/sharesApi";

import { WIDGET_LABELS } from "./labels";

/**
 * 조직의 공유한 화면 목록(2026-11-10, 5단계). 줄은 앱 이름(공유한 화면으로 가는 링크) · 만든 사람과 고친 날 · 공개 링크가 켜졌는지이고,
 * 그 대화를 볼 수 있으면 「대화 보기」, 끝낼 수 있으면 「공유 끝내기」가 선다.
 *
 * ⚠ 기다리는 얼굴은 같은 목록의 줄 자리에 막대만 둔다. 판정(볼 수 있는지 · 끝낼 수 있는지)은 창구가 줄에 실어 준다.
 */
const LABELS = WIDGET_LABELS.sharedList;

type Loaded = { readonly kind: "loading" } | { readonly kind: "failed"; readonly error: string } | { readonly kind: "ready"; readonly rows: ReadonlyArray<SharedRowView> };

export function SharedList()
{
    const [loaded, setLoaded] = useState<Loaded>({ kind: "loading" });
    const [error, setError] = useState<string | null>(null);

    const load = useCallback(async (): Promise<void> =>
    {
        const got = await listShares();

        setLoaded(got.ok ? { kind: "ready", rows: got.value } : { kind: "failed", error: got.error });
    }, []);

    useEffect(() =>
    {
        void load();
    }, [load]);

    const revoke = async (id: string): Promise<void> =>
    {
        const got = await revokeShare(id);

        setError(got.ok ? null : got.error);
        await load();
    };

    if (loaded.kind === "loading")
    {
        return (
            <ul aria-label={LABELS.list} aria-busy className="flex flex-col divide-y rounded-lg border">
                {[6, 9, 5].map((length) => (
                    <li key={length} aria-hidden className="flex items-center gap-3 px-4 py-3">
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <span className="font-medium"><PendingText length={length} /></span>
                            <span className="text-[length:var(--ui-text-sm)] text-muted-foreground"><PendingText length={length * 2} /></span>
                        </span>
                    </li>
                ))}
            </ul>
        );
    }

    if (loaded.kind === "failed")
    {
        return <ErrorText>{loaded.error}</ErrorText>;
    }

    if (loaded.rows.length === 0)
    {
        return <EmptyState media={<Share className="size-6" aria-hidden />} title={LABELS.empty} description={LABELS.emptyBody} />;
    }

    return (
        <div className="flex flex-col gap-2">
            {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
            <ul aria-label={LABELS.list} className="flex flex-col divide-y rounded-lg border">
                {loaded.rows.map((row) => (
                    <li key={row.id} data-share={row.id} className="flex items-center gap-3 px-4 py-3">
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <Link href={paths.sharedWidget(row.id)} className="truncate font-medium hover:underline">{row.appName}</Link>
                            <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">
                                {LABELS.by(row.createdByName, monthDay(row.updatedAt))}
                                {row.public ? ` · ${LABELS.public}` : null}
                            </span>
                        </span>
                        {row.sessionId === undefined ? null : (
                            <Button variant="ghost" size="sm" nativeButton={false} render={<Link href={paths.session(row.sessionId)} />}>{LABELS.conversation}</Button>
                        )}
                        {row.canManage ? <Button variant="ghost" size="sm" onClick={() => void revoke(row.id)}>{LABELS.revoke}</Button> : null}
                    </li>
                ))}
            </ul>
        </div>
    );
}
