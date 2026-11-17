"use client";

import { useState, useTransition, type ReactNode } from "react";
import Link from "next/link";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { PendingText } from "@os-playground/blocks/pending";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@os-playground/ui/components/alert-dialog";
import { Button } from "@os-playground/ui/components/button";
import { Share } from "@os-playground/ui/icons";

import { revokeShareAction } from "@/app/(app)/_lib/shareActions";
import { ErrorText } from "@/components/screen/ErrorText";
import { monthDay } from "@/lib/format";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";
import type { SharedRowView } from "@/lib/shareResult";

import { WIDGET_LABELS } from "./labels";

/**
 * 조직의 공유한 화면 목록(2026-11-10, 5단계). 줄은 앱 이름(공유한 화면으로 가는 링크) · 만든 사람과 고친 날 · 공개 링크가 켜졌는지이고,
 * 그 대화를 볼 수 있으면 「대화 보기」, 끝낼 수 있으면 「공유 끝내기」(확인 다이얼로그를 거친다)가 선다.
 *
 * ⚠ 기다리는 얼굴은 같은 줄(`ShareRow`)에 막대를 넣어 그린다(`view` 가 `null`). 판정(볼 수 있는지 · 끝낼 수 있는지)은 창구가 줄에 담아 준다.
 * ⚠ **값은 서버가 읽어 넘긴다**(`drive/_lib/loadShares.ts`). 공유 끝내기는 Server Action 이고 끝나면 서버가 목록을 다시 그린다(2026-11-12).
 */
const LABELS = WIDGET_LABELS.sharedList;

/** 목록의 한 줄. 값이 오기 전과 뒤가 같은 마크업이다 */
function ShareRow({ title, meta, actions, share }: { readonly title: ReactNode; readonly meta: ReactNode; readonly actions?: ReactNode; readonly share?: string })
{
    return (
        <li data-share={share} aria-hidden={share === undefined ? true : undefined} className="flex items-center gap-3 px-4 py-3">
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate font-medium">{title}</span>
                <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">{meta}</span>
            </span>
            {actions}
        </li>
    );
}

function RevokeShare({ row, onRevoke }: { readonly row: SharedRowView; readonly onRevoke: (id: string) => void })
{
    const [asking, setAsking] = useState(false);

    return (
        <>
            <Button variant="ghost" size="sm" aria-label={LABELS.revokeOf(row.appName)} onClick={() => setAsking(true)}>{LABELS.revoke}</Button>
            <AlertDialog open={asking} onOpenChange={setAsking}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{LABELS.confirmTitle(row.appName)}</AlertDialogTitle>
                        <AlertDialogDescription>{LABELS.confirmBody}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{LABELS.cancel}</AlertDialogCancel>
                        <AlertDialogAction variant="destructive" onClick={() => onRevoke(row.id)}>{LABELS.revoke}</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}

export function SharedList({ view }: { readonly view: Sent<ReadonlyArray<SharedRowView>> | null })
{
    const [error, setError] = useState<string | null>(null);
    const [, startTransition] = useTransition();

    const revoke = (id: string): void =>
    {
        startTransition(async () =>
        {
            const got = await revokeShareAction(id, true);

            setError(got.ok ? null : got.error);
        });
    };

    if (view === null)
    {
        return (
            <ul aria-label={LABELS.list} aria-busy className="flex flex-col divide-y rounded-lg border">
                {[6, 9, 5].map((length) => <ShareRow key={length} title={<PendingText length={length} />} meta={<PendingText length={length * 2} />} />)}
            </ul>
        );
    }

    if (!view.ok)
    {
        return <ErrorText>{view.error}</ErrorText>;
    }

    if (view.value.length === 0)
    {
        return <EmptyState media={<Share className="size-6" aria-hidden />} title={LABELS.empty} description={LABELS.emptyBody} />;
    }

    return (
        <div className="flex flex-col gap-2">
            {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
            <ul aria-label={LABELS.list} className="flex flex-col divide-y rounded-lg border">
                {view.value.map((row) => (
                    <ShareRow
                        key={row.id}
                        share={row.id}
                        title={<Link href={paths.sharedWidget(row.id)} className="hover:underline">{row.appName}</Link>}
                        meta={<>{LABELS.by(row.createdByName, monthDay(row.updatedAt))}{row.public ? ` · ${LABELS.public}` : null}</>}
                        actions={(
                            <>
                                {row.sessionId === undefined ? null : (
                                    <Button variant="ghost" size="sm" aria-label={LABELS.conversationOf(row.appName)} nativeButton={false} render={<Link href={paths.session(row.sessionId)} />}>{LABELS.conversation}</Button>
                                )}
                                {row.canManage ? <RevokeShare row={row} onRevoke={revoke} /> : null}
                            </>
                        )}
                    />
                ))}
            </ul>
        </div>
    );
}
