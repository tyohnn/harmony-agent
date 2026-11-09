"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Schema } from "effect";

import { PendingText } from "@os-playground/blocks/pending";
import { ChannelScope, SpaceScope } from "@os-playground/agents";
import { EmptyState } from "@os-playground/blocks/empty-state";
import { Button } from "@os-playground/ui/components/button";
import { Inbox } from "@os-playground/ui/icons";

import { noticeFrom, noticeLink, wallTimeOf } from "@/lib/appAccess";
import { paths } from "@/lib/paths";
import { read, send } from "@/lib/request";
import { ErrorText } from "@/components/screen/ErrorText";

/**
 * 조직의 받은편지함(9단계). 앱이 `notify` 로 보낸 알림과 에이전트가 올린 보고가 최근 것부터 선다. 읽지 않은 알림은 「읽음으로 표시」를 단다.
 *
 * ⚠ 받은편지함은 부른 사람의 것이다(2026-11-09). 나를 부른 채널의 멘션이 서고, 읽음은 사람마다다. 「스레드 보기」 · 「채널 보기」를 누르면 그 알림을 읽음으로 적는다.
 * ⚠ 펼쳐 둔 동안 10초마다 다시 읽는다. 알림은 이 화면이 모르는 사이(앱의 부름 · 에이전트의 차례)에 온다.
 * ⚠ 알림의 글은 보낸 이가 정한 것이라 글로만 그린다. 링크나 HTML 로 읽지 않는다. 에이전트의 보고에 붙는 「스레드 보기」 · 「채널 보기」는
 *    커널이 그 세션에서 찾아 실은 채널 · 스레드 칸으로만 짓는다(`noticeLink`).
 * ⚠ 사이드바에 아직 자리가 없어 `/inbox` 라우트에 홀로 선다. 메뉴의 자리가 정해지면 그 자리에 이 조각을 끼운다.
 */
const Source = Schema.Union([
    Schema.Struct({ type: Schema.Literal("app_actor"), appId: Schema.String, appName: Schema.String, sessionId: Schema.optionalKey(Schema.String), deploymentId: Schema.optionalKey(Schema.String) }),
    Schema.Struct({ type: Schema.Literal("session_actor"), sessionId: Schema.String, instanceId: Schema.String, channel: Schema.optionalKey(ChannelScope), threadId: Schema.optionalKey(Schema.String) }),
    Schema.Struct({ type: Schema.Literal("memory_compiler"), space: SpaceScope, path: Schema.String }),
    Schema.Struct({ type: Schema.Literal("channel_mention"), channel: ChannelScope, messageId: Schema.String, by: Schema.Struct({ userId: Schema.String, name: Schema.String }) }),
]);

const Notice = Schema.Struct({ id: Schema.String, title: Schema.String, body: Schema.optionalKey(Schema.String), source: Source, createdAt: Schema.String, readAt: Schema.optionalKey(Schema.String) });

const Deployment = Schema.Struct({ id: Schema.String, name: Schema.String });

const REFRESH_MS = 10_000;

export function InboxList()
{
    const [notices, setNotices] = useState<ReadonlyArray<typeof Notice.Type> | undefined | null>(null);
    const [deployments, setDeployments] = useState<Readonly<Record<string, string>>>({});

    const load = useCallback((): void =>
    {
        void read(Schema.Array(Notice), paths.inboxApi()).then(setNotices);
        void read(Schema.Array(Deployment), paths.instancesApi()).then((found) => setDeployments(Object.fromEntries((found ?? []).map((row) => [row.id, row.name]))));
    }, []);

    useEffect(() =>
    {
        const timer = setInterval(load, REFRESH_MS);

        load();

        return () => clearInterval(timer);
    }, [load]);

    const markRead = (id: string): void =>
    {
        void send(Schema.Unknown, paths.notificationApi(id), { method: "PATCH" }).then(load);
    };

    if (notices === null)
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
