"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";

import { fold, type Decision } from "@os-playground/session";
import { Button } from "@os-playground/ui/components/button";

import { Transcript } from "@/components/transcript/Transcript";
import { lockAnswer, settleAnswer, type AnswerLocks } from "@/lib/answers";
import type { Post } from "@/lib/channelApi";
import { clockLabel } from "@/lib/channel";
import { statusWord } from "@/lib/format";
import { paths } from "@/lib/paths";
import * as api from "@/lib/sessionApi";
import { useSessionEvents } from "@/lib/useSessionEvents";
import { useViewer } from "@/lib/useViewer";

import { ChannelComposer } from "./ChannelComposer";
import { MessageBody } from "./MessageBody";

/**
 * 스레드 칸. 채널 본문의 메시지 하나와 그 아래에서 답하는 에이전트의 세션을 오른쪽 칸에 연다(Slack 의 스레드).
 *
 * ⚠ **스레드의 답은 세션이다.** 세션은 (스레드, 에이전트)마다 하나이고, 칸은 고른 세션의 대화를 세션 화면과 같은 줄로 그린다.
 *    승인 카드도 여기서 답한다. 남이 시작한 차례의 승인 카드는 기다리는 중으로만 선다(12b). 「세션 열기」는 곁칸까지 갖춘 세션 화면으로 간다.
 * ⚠ 에이전트가 둘 이상이면 머리의 이름으로 고른다. 처음에는 마지막으로 부른 에이전트다.
 * ⚠ 답을 보내면 부른 에이전트(없으면 마지막으로 부른 에이전트)의 세션으로 간다. 9단계에 코디네이터에게 한 옛 말에는 여기서 답하지
 *    않고 세션 화면에서 잇는다.
 */
function ThreadTranscript({ sessionId }: { readonly sessionId: string })
{
    const { events } = useSessionEvents(sessionId);
    const view = useMemo(() => fold(events.map((timed) => timed.event)), [events]);
    const [answering, setAnswering] = useState<AnswerLocks>(new Set());
    const viewer = useViewer();

    return (
        <Transcript
            view={view}
            {...(viewer === undefined ? {} : { viewer })}
            actions={{
                answer: (requestId: string, decision: Decision) =>
                {
                    const locked = lockAnswer(answering, requestId);

                    if (locked === undefined)
                    {
                        return;
                    }

                    setAnswering(locked);
                    void api.answerPermission(sessionId, requestId, decision).then((ok) => setAnswering((current) => settleAnswer(current, requestId, ok)));
                },
                answering,
                openChanges: () => undefined,
                sendNow: (queueId) => void api.sendQueuedNow(sessionId, queueId),
                removeQueued: (queueId) => void api.removeQueued(sessionId, queueId),
                reply: () => undefined,
                sessionFile: (path) => paths.fileRawApi(sessionId, path),
                openBackground: () => undefined,
            }}
        />
    );
}

export function ThreadPane({ post, names, onReply, blocked }: {
    readonly post: Post;
    readonly names: ReadonlyArray<string>;
    /** 들어온 사람이 구성원이 아니면 답글 입력칸 대신 서는 것(12b, `JoinBar`) */
    readonly blocked?: ReactNode;
    /** 스레드에 답한다. 보냈으면 `true` */
    readonly onReply: (text: string) => Promise<boolean>;
})
{
    const [picked, setPicked] = useState<string | null>(null);
    const chosen = post.threads.find((thread) => thread.sessionId === picked) ?? post.threads.at(-1);

    return (
        <div data-slot="thread-pane" className="flex h-full min-h-0 flex-col">
            <div className="flex flex-col gap-1 border-b border-border px-4 py-3">
                <p className="flex items-baseline gap-2">
                    <span className="font-semibold">{post.author.name}</span>
                    <time dateTime={post.at} className="text-[length:var(--ui-text-xs)] text-muted-foreground">{clockLabel(post.at)}</time>
                </p>
                <MessageBody text={post.text} names={names} />
            </div>
            {post.threads.length === 0
                ? <p className="px-4 py-6 text-[length:var(--ui-text-sm)] text-muted-foreground">아직 답한 에이전트가 없어요. @로 에이전트를 불러 보세요.</p>
                : (
                    <div className="flex items-center gap-1 border-b border-border px-3 py-1.5" role="group" aria-label="답하는 에이전트">
                        {post.threads.map((thread) => (
                            <Button
                                key={thread.sessionId}
                                variant={thread.sessionId === chosen?.sessionId ? "secondary" : "ghost"}
                                size="sm"
                                aria-pressed={thread.sessionId === chosen?.sessionId}
                                onClick={() => setPicked(thread.sessionId)}
                            >
                                {thread.name}
                                <span className="text-muted-foreground">{statusWord(thread.status)}</span>
                            </Button>
                        ))}
                        {chosen === undefined ? null : <Button variant="ghost" size="sm" className="ml-auto" render={<Link href={paths.session(chosen.sessionId)} />}>세션 열기</Button>}
                    </div>
                )}
            <div className="flex min-h-0 flex-1 flex-col">{chosen === undefined ? null : <ThreadTranscript key={chosen.sessionId} sessionId={chosen.sessionId} />}</div>
            <div className="p-3">
                {post.legacy
                    ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">이 스레드는 세션 화면에서 이어 말해요.</p>
                    : (blocked ?? <ChannelComposer label="답글" placeholder="답글 보내기…" names={names} onSubmit={onReply} />)}
            </div>
        </div>
    );
}
