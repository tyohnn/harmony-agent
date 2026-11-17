"use client";

import { useEffect, useState, type ReactNode } from "react";

import { PendingText } from "@os-playground/blocks/pending";
import { Button } from "@os-playground/ui/components/button";
import { personName } from "@os-playground/session";
import { Bot, FileText } from "@os-playground/ui/icons";
import type { IconComponent } from "@os-playground/ui/icons/names";

import { clockLabel, dayLabel, reactionsOf, threadFooter, withDays } from "@/lib/channel";
import type { Thread } from "@/lib/channelApi";

import { MessageBody } from "./MessageBody";

/**
 * 채널의 메시지 줄. Slack 의 채널을 따른다(화면 사진): 얼굴 · 굵은 이름 · 시각, 여러 줄의 텍스트, 반응, 그 아래 스레드 줄(답하는 이의
 * 얼굴 · 「답글 2개」 · 마지막 답글의 때), 파일 카드, 가운데 선 시스템 줄, 날이 바뀌는 곳의 날짜 알약.
 *
 * ⚠ 에이전트의 답은 본문에 서지 않고 스레드에만 선다. 스레드 줄을 누르면 오른쪽에 스레드 칸이 열린다.
 * ⚠ 반응은 스레드에서 답하는 세션마다 그 상태의 반응 하나다(👀 보는 중 · ✋ 승인을 기다려요 · ✅ 끝났어요 · ⚠️ 멈췄어요).
 * ⚠ 시스템 줄은 얼굴 위치에 그 일을 말하는 아이콘을 둔다(Slack 의 참여 · 이름 바꾸기 줄).
 * ⚠ 파일 카드는 그 채널의 공간에서 쓴 버전이다. 누르면 「파일 및 링크」 탭에서 그 파일을 연다.
 */
export type ChannelItem =
    | {
        readonly kind: "post";
        readonly id: string;
        readonly at: string;
        readonly author: string;
        readonly agent: boolean;
        readonly text: string;
        readonly threads: ReadonlyArray<Thread>;
    }
    | { readonly kind: "file"; readonly id: string; readonly at: string; readonly author: string; readonly agent: boolean; readonly path: string; readonly version: number }
    | { readonly kind: "system"; readonly id: string; readonly at: string; readonly icon: IconComponent; readonly body: ReactNode };

function Face({ name, agent, size = "md" }: { readonly name: string; readonly agent: boolean; readonly size?: "md" | "sm" })
{
    return (
        <span aria-hidden className={`flex shrink-0 items-center justify-center rounded-md bg-muted font-semibold text-muted-foreground ${size === "md" ? "size-9" : "size-5 text-[length:var(--ui-text-xs)]"}`}>
            {agent && size === "md" ? <Bot className="size-5" /> : name.slice(0, 1)}
        </span>
    );
}

function Header({ name, at, now }: { readonly name: string; readonly at: string; readonly now: number })
{
    return (
        <p className="flex items-baseline gap-2">
            <span className="font-semibold">{name}</span>
            <time dateTime={at} className="text-[length:var(--ui-text-xs)] text-muted-foreground">{now === 0 ? "" : clockLabel(at)}</time>
        </p>
    );
}

function ThreadRow({ threads, now, active, onOpen }: { readonly threads: ReadonlyArray<Thread>; readonly now: number; readonly active: boolean; readonly onOpen: () => void })
{
    const footer = threadFooter(threads);

    if (footer === undefined)
    {
        return null;
    }

    return (
        <>
            <div className="flex flex-wrap gap-1" aria-label="반응">
                {reactionsOf(threads).map((reaction) => (
                    <span key={reaction.emoji} title={reaction.label} className="flex h-6 items-center gap-1 rounded-full border border-border px-2 text-[length:var(--ui-text-xs)]">
                        <span aria-hidden>{reaction.emoji}</span>
                        <span className="sr-only">{reaction.label}</span>
                        {reaction.count}
                    </span>
                ))}
            </div>
            <button
                type="button"
                data-slot="thread-footer"
                aria-pressed={active}
                onClick={onOpen}
                className="-ml-1 flex w-fit max-w-full items-center gap-2 rounded-md border border-transparent px-1 py-0.5 text-left hover:border-border hover:bg-background aria-pressed:border-border aria-pressed:bg-background"
            >
                <span className="flex -space-x-1">{footer.names.map((name) => <Face key={name} name={name} agent size="sm" />)}</span>
                <span className="font-medium text-primary">{footer.replies === 0 ? "스레드 보기" : `답글 ${footer.replies}개`}</span>
                <span className="truncate text-[length:var(--ui-text-xs)] text-muted-foreground">
                    {footer.live ? `${footer.names.join(", ")} 답하는 중` : now === 0 ? footer.names.join(", ") : `${footer.names.join(", ")} · 마지막 답글 ${dayLabel(footer.lastAt, now)} ${clockLabel(footer.lastAt)}`}
                </span>
            </button>
        </>
    );
}

export function MessageList({ items, names, activeThread, onOpenThread, onOpenFile, empty }: {
    readonly items: ReadonlyArray<ChannelItem>;
    /** 멘션으로 칠할 구성원의 이름 */
    readonly names: ReadonlyArray<string>;
    readonly activeThread?: string;
    readonly onOpenThread: (postId: string) => void;
    readonly onOpenFile: (path: string) => void;
    readonly empty?: ReactNode;
})
{
    const [now, setNow] = useState(0);

    useEffect(() => setNow(Date.now()), [items]);

    return (
        <div aria-label="메시지" className="flex flex-col gap-1 px-5 py-4">
            {items.length === 0 ? empty : null}
            {withDays(items, now).map((row) =>
            {
                if (row.kind === "day")
                {
                    return (
                        <div key={`day-${row.key}`} role="separator" aria-label={row.label} className="my-3 flex items-center gap-3">
                            <span className="h-px flex-1 bg-border" />
                            <span className="rounded-full border border-border px-3 py-0.5 text-[length:var(--ui-text-xs)] font-medium">{now === 0 ? "" : row.label}</span>
                            <span className="h-px flex-1 bg-border" />
                        </div>
                    );
                }

                const item = row.item;

                switch (item.kind)
                {
                    case "system":
                        return (
                            <p key={item.id} data-slot="system-line" className="flex items-center gap-3 px-1 py-1 text-[length:var(--ui-text-sm)] text-muted-foreground">
                                <span aria-hidden className="flex w-9 shrink-0 justify-center"><item.icon className="size-4" /></span>
                                <span className="min-w-0">{item.body}</span>
                            </p>
                        );
                    case "file":
                        return (
                            <article key={item.id} data-slot="message" className="flex gap-3 rounded-md px-1 py-1.5 hover:bg-muted/30">
                                <Face name={item.author} agent={item.agent} />
                                <div className="flex min-w-0 flex-1 flex-col gap-1">
                                    <Header name={item.author} at={item.at} now={now} />
                                    <p className="text-muted-foreground">{item.version === 1 ? "파일을 업로드했어요." : "새 버전을 업로드했어요."}</p>
                                    <button
                                        type="button"
                                        onClick={() => onOpenFile(item.path)}
                                        className="flex w-fit max-w-sm items-center gap-3 rounded-lg border border-border px-3 py-2 text-left hover:bg-muted/40"
                                    >
                                        <FileText className="size-7 shrink-0 text-primary" aria-hidden />
                                        <span className="flex min-w-0 flex-col">
                                            <span className="truncate font-medium">{item.path}</span>
                                            <span className="text-[length:var(--ui-text-xs)] text-muted-foreground">버전 {item.version}</span>
                                        </span>
                                    </button>
                                </div>
                            </article>
                        );
                    case "post":
                        return (
                            <article key={item.id} data-slot="message" aria-label={`${item.agent ? item.author : personName(item.author)}의 메시지`} className="flex gap-3 rounded-md px-1 py-1.5 hover:bg-muted/30">
                                <Face name={item.author} agent={item.agent} />
                                <div className="flex min-w-0 flex-1 flex-col gap-1">
                                    <Header name={item.author} at={item.at} now={now} />
                                    <MessageBody text={item.text} names={names} />
                                    <ThreadRow threads={item.threads} now={now} active={activeThread === item.id} onOpen={() => onOpenThread(item.id)} />
                                </div>
                            </article>
                        );
                }
            })}
        </div>
    );
}

/**
 * 채널의 본문이 오기 전. 채널의 시작(큰 이름과 한 줄)과 메시지 몇 줄이 같은 여백 · 같은 얼굴 크기로 막대로 선다.
 *
 * ⚠ 메시지는 아래부터 쌓이는 것이 아니라 위에서 내려오므로, 값이 와도 시작 칸과 첫 메시지의 위치가 그대로다.
 */
export function ChannelFeedPending({ actions = [] }: {
    /** 채널의 시작 칸에 서는 버튼의 글자 수(팀 채널의 「팀원 추가」 · 「프로젝트 만들기」). 값이 와도 줄이 밀리지 않게 같은 위치에 세운다 */
    readonly actions?: ReadonlyArray<number>;
})
{
    return (
        <div aria-busy>
            <section aria-hidden className="flex flex-col gap-2 px-5 pt-8 pb-2">
                <h2 className="flex items-center gap-2 text-[length:var(--ui-text-2xl)] font-semibold"><PendingText length={8} /></h2>
                <p className="text-muted-foreground"><PendingText length={36} /></p>
                {actions.length === 0 ? null : (
                    <div className="flex gap-2 pt-1">
                        {actions.map((length, index) => <Button key={index} variant="outline" size="sm" disabled tabIndex={-1}><PendingText length={length} /></Button>)}
                    </div>
                )}
            </section>
            <div aria-hidden className="flex flex-col gap-1 px-5 py-4">
                {[22, 34, 16].map((length) => (
                    <div key={length} className="flex gap-3 rounded-md px-1 py-1.5">
                        <span data-slot="skeleton" className="cn-skeleton size-9 shrink-0 animate-pulse rounded-md" />
                        <div className="flex min-w-0 flex-1 flex-col gap-1">
                            <p><PendingText length={5} /></p>
                            <p><PendingText length={length} /></p>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}
