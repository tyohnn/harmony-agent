"use client";

import { useOptimistic, useTransition } from "react";
import Link from "next/link";

import { PendingText } from "@os-playground/blocks/pending";
import { EmptyState } from "@os-playground/blocks/empty-state";
import { Button } from "@os-playground/ui/components/button";
import { Inbox } from "@os-playground/ui/icons";

import { markReadAction } from "@/app/(app)/_lib/inboxActions";
import type { InboxView } from "@/app/(app)/inbox/_lib/loadInbox";
import { noticeFrom, noticeLink, wallTimeOf } from "@/lib/appAccess";
import { markedRead, type Notice } from "@/lib/inboxApi";
import { ErrorText } from "@/components/screen/ErrorText";

/**
 * 조직의 받은편지함(9단계). 앱이 `notify` 로 보낸 알림과 에이전트가 업로드한 보고가 최근 것부터 선다. 읽지 않은 알림은 「읽음으로 표시」를 단다.
 *
 * ⚠ 받은편지함은 호출한 사람의 것이다(2026-11-09). 나를 멘션한 채널의 멘션이 서고, 읽음은 사람마다다. 「스레드 보기」 · 「채널 보기」를 누르면 그 알림을 읽음으로 적는다.
 * ⚠ **값은 서버가 읽어 넘긴다**(`loadInbox`). 알림은 이 화면이 모르는 사이(앱의 부름 · 에이전트의 턴)에 오는데, 셸의 신호(`ShellLive`)가 오면 서버가 다시 그려
 *    목록이 맞춰진다. 시계로 다시 읽지 않는다. 읽음 표시는 Server Action 이고 먼저 읽음으로 그린다(`useOptimistic`).
 * ⚠ 알림의 문구는 보낸 이가 정한 것이라 텍스트로만 그린다. 링크나 HTML 로 읽지 않는다. 에이전트의 보고에 붙는 「스레드 보기」 · 「채널 보기」는
 *    커널이 그 세션에서 찾아 담은 채널 · 스레드 칸으로만 짓는다(`noticeLink`).
 * ⚠ 사이드바에 아직 항목이 없어 `/inbox` 라우트에 홀로 선다. 메뉴의 위치가 정해지면 그 위치에 이 조각을 끼운다.
 */
export function InboxList({ view }: { readonly view: InboxView | null })
{
    const [, startTransition] = useTransition();
    const [notices, markOptimistically] = useOptimistic(view?.notices, (current: ReadonlyArray<Notice> | undefined, mark: { readonly id: string; readonly at: string }) => (current === undefined ? current : markedRead(current, mark.id, mark.at)));
    const deployments = view?.deployments ?? {};

    // ⚠ 먼저 읽음으로 그리고, 액션이 끝나면 서버가 다시 그린 값으로 맞춘다(`refresh()`). 실패하면 처음 값으로 돌아온다
    const markRead = (id: string): void =>
    {
        startTransition(async () =>
        {
            markOptimistically({ id, at: new Date().toISOString() });
            await markReadAction(id);
        });
    };

    if (view === null)
    {
        return (
            <ul aria-label="받은 알림" aria-busy className="flex flex-col divide-y rounded-lg border">
                {[8, 12, 6].map((length) => (
                    <li key={length} aria-hidden className="flex items-start gap-3 px-4 py-3">
                        <span aria-hidden className="mt-2 size-2 shrink-0 rounded-full bg-transparent" />
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <span className="font-medium"><PendingText length={length} /></span>
                            <span className="text-[length:var(--ui-text-sm)] text-muted-foreground"><PendingText length={length * 2} /></span>
                        </span>
                    </li>
                ))}
            </ul>
        );
    }

    if (notices === undefined)
    {
        return <ErrorText>알림을 읽지 못했어요. 새로고침해 주세요.</ErrorText>;
    }

    return notices.length === 0
        ? <EmptyState media={<Inbox className="size-6" aria-hidden />} title="받은 알림이 없어요" />
        : (
            <ul aria-label="받은 알림" data-reveal="" className="flex flex-col divide-y rounded-lg border">
                {notices.map((notice) =>
                {
                    const link = noticeLink(notice.source);

                    return (
                        <li key={notice.id} data-unread={notice.readAt === undefined} className="flex items-start gap-3 px-4 py-3">
                            <span aria-hidden className={`mt-2 size-2 shrink-0 rounded-full ${notice.readAt === undefined ? "bg-primary" : "bg-transparent"}`} />
                            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                <span className="font-medium">{notice.title}</span>
                                {notice.body === undefined ? null : <span className="whitespace-pre-wrap text-[length:var(--ui-text-sm)]">{notice.body}</span>}
                                <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">
                                    {[noticeFrom(notice.source, deployments), wallTimeOf(notice.createdAt)].filter((part) => part !== undefined).join(" · ")}
                                    {link === undefined ? null : <> · <Link href={link.href} className="text-primary hover:underline" onClick={notice.readAt === undefined ? () => markRead(notice.id) : undefined}>{link.label}</Link></>}
                                </span>
                            </span>
                            {notice.readAt === undefined ? <Button variant="ghost" size="sm" onClick={() => markRead(notice.id)}>읽음으로 표시</Button> : null}
                        </li>
                    );
                })}
            </ul>
        );
}
