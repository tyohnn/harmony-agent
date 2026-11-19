"use client";

import { startTransition, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";

import { fold, type Decision } from "@os-playground/session";
import { Button } from "@os-playground/ui/components/button";
import { CircleCheck } from "@os-playground/ui/icons";

import { answerPermissionAction, answerQuestionAction, removeQueuedAction, sendQueuedNowAction } from "@/app/(app)/_lib/sessionActions";
import { Transcript } from "@/components/transcript/Transcript";
import { lockAnswer, settleAnswer, type AnswerLocks } from "@/lib/answers";
import type { CoordinatorLine, Post } from "@/lib/channelApi";
import { clockLabel, doneLabel } from "@/lib/channel";
import { statusWord } from "@/lib/format";
import { paths } from "@/lib/paths";
import { useSessionEvents } from "@/lib/useSessionEvents";
import { useViewer } from "@/lib/useViewer";

import { ChannelComposer, type ChannelComposerMentions } from "./ChannelComposer";
import { MessageBody } from "./MessageBody";
import { ViewOnlyNote } from "./ViewOnlyNote";

/**
 * 스레드 칸. 채널 본문의 메시지 하나와 그 아래에서 답하는 이들을 오른쪽 칸에 연다(Slack 의 스레드).
 *
 * ⚠ **팀원의 답은 세션이다.** 세션은 (스레드, 에이전트)마다 하나이고, 칸은 선택한 세션의 대화를 세션 화면과 같은 줄로 그린다. 승인 카드도 여기서 답한다.
 *    남이 시작한 턴의 승인 카드는 기다리는 중으로만 선다(12b). 다른 사람이 만든 프로젝트의 스레드는 입력칸과 승인 단추 없이 보기만 한다(2026-11-18).
 *    「세션 열기」는 사이드 패널까지 갖춘 세션 화면으로 간다.
 * ⚠ **팀 코디네이터 · 코디네이터의 답은 스레드의 메시지로 선다(10c-5).** 코디네이터는 채널 세션 하나에서 답하므로, 그 스레드에서 받은 말과 답만 메시지 줄로 그리고
 *    「세션 열기」는 채널 세션으로 간다.
 * ⚠ 에이전트가 둘 이상이면 머리의 이름으로 선택한다. 처음에는 마지막으로 호출한 이다.
 * ⚠ 이 칸의 대화도 세션 이벤트(SSE)로 그려지므로 승인 · 대기열의 바꾸기(`sessionActions.ts`)는 `refresh()` 하지 않는다.
 * ⚠ 답을 보내면 멘션한 에이전트(없으면 마지막으로 멘션한 이)가 받는다. 끝난 스레드에 답하면 다시 열린다. 「완료」는 스레드를 끝내고 팀 코디네이터 · 코디네이터에게
 *    알린다. 9단계에 코디네이터에게 한 옛 말에는 여기서 답하지 않고 세션 화면에서 잇는다.
 */
function ThreadTranscript({ sessionId, viewOnly }: { readonly sessionId: string; readonly viewOnly: boolean })
{
    const { events } = useSessionEvents(sessionId);
    const view = useMemo(() => fold(events.map((timed) => timed.event)), [events]);
    const [answering, setAnswering] = useState<AnswerLocks>(new Set());
    const viewer = useViewer();

    return (
        <Transcript
            view={view}
            {...(viewer === undefined ? {} : { viewer })}
            viewOnly={viewOnly}
            actions={{
                answer: (requestId: string, decision: Decision) =>
                {
                    const locked = lockAnswer(answering, requestId);

                    if (locked === undefined)
                    {
                        return;
                    }

                    setAnswering(locked);
                    startTransition(async () =>
                    {
                        const sent = await answerPermissionAction(sessionId, requestId, decision);

                        setAnswering((current) => settleAnswer(current, requestId, sent.ok));
                    });
                },
                answerQuestion: (requestId, answers) =>
                {
                    const locked = lockAnswer(answering, requestId);

                    if (locked === undefined)
                    {
                        return;
                    }

                    setAnswering(locked);
                    startTransition(async () =>
                    {
                        const sent = await answerQuestionAction(sessionId, requestId, answers);

                        setAnswering((current) => settleAnswer(current, requestId, sent.ok));
                    });
                },
                answering,
                openChanges: () => undefined,
                sendNow: (queueId) => startTransition(async () => void (await sendQueuedNowAction(sessionId, queueId))),
                removeQueued: (queueId) => startTransition(async () => void (await removeQueuedAction(sessionId, queueId))),
                reply: () => undefined,
                sessionFile: (path) => paths.fileRawApi(sessionId, path),
                openBackground: () => undefined,
            }}
        />
    );
}

/** 코디네이터의 줄: 그 스레드에서 채널 세션이 받은 말(사용자 메시지 · 에이전트가 전한 메시지)과 코디네이터의 답을 메시지로 그린다 */
function CoordinatorLines({ lines, names }: { readonly lines: ReadonlyArray<CoordinatorLine>; readonly names: ReadonlyArray<string> })
{
    return (
        <ol data-slot="coordinator-lines" className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3">
            {lines.map((line, index) => (
                <li key={`${line.at}-${line.role}-${index}`} data-role={line.role} className="flex flex-col gap-0.5">
                    <p className="flex items-baseline gap-2">
                        <span className="font-semibold">{line.who}</span>
                        {line.role === "relay" ? <span className="text-[length:var(--ui-text-xs)] text-muted-foreground">전한 메시지</span> : null}
                        <time dateTime={line.at} className="text-[length:var(--ui-text-xs)] text-muted-foreground">{clockLabel(line.at)}</time>
                    </p>
                    <MessageBody text={line.text} names={names} />
                </li>
            ))}
        </ol>
    );
}

export function ThreadPane({ post, names, composer, onReply, onComplete, blocked: notMember, viewOnly = false }: {
    readonly post: Post;
    readonly names: ReadonlyArray<string>;
    /** 답글 입력칸의 `@` 후보와 채널에 없는 에이전트를 더하는 길 */
    readonly composer: ChannelComposerMentions;
    /** 들어온 사람이 구성원이 아니면 답글 입력칸 대신 서는 것(12b, `JoinBar`) */
    readonly blocked?: ReactNode;
    /**
     * 다른 사람이 만든 프로젝트의 스레드면 `true`(2026-11-18). 답글 입력칸 · 「완료하기」 대신 「보기만 할 수 있어요」가 서고 승인 카드에 단추가 서지 않는다
     */
    readonly viewOnly?: boolean;
    /** 스레드에 답한다. 보냈으면 `true` */
    readonly onReply: (text: string) => Promise<boolean>;
    /** 스레드를 끝낸다(「완료」) */
    readonly onComplete: () => Promise<void>;
})
{
    const [picked, setPicked] = useState<string | null>(null);
    const [completing, setCompleting] = useState(false);
    const chosen = post.threads.find((thread) => thread.sessionId === picked) ?? post.threads.at(-1);
    const blocked = viewOnly ? <ViewOnlyNote /> : notMember;

    return (
        <div data-slot="thread-pane" className="flex h-full min-h-0 flex-col">
            <div className="flex flex-col gap-1 border-b border-border px-4 py-3">
                <p className="flex items-baseline gap-2">
                    <span className="font-semibold">{post.author.name}</span>
                    <time dateTime={post.at} className="text-[length:var(--ui-text-xs)] text-muted-foreground">{clockLabel(post.at)}</time>
                </p>
                <MessageBody text={post.text} names={names} />
                {post.done === undefined
                    ? null
                    : (
                        <p data-slot="thread-done" className="flex items-center gap-1.5 text-[length:var(--ui-text-sm)] text-muted-foreground">
                            <CircleCheck className="size-4 shrink-0 text-success" aria-hidden />
                            {doneLabel(post.done)}
                        </p>
                    )}
            </div>
            {post.threads.length === 0
                ? <p className="px-4 py-6 text-[length:var(--ui-text-sm)] text-muted-foreground">아직 답한 에이전트가 없어요. @로 에이전트를 멘션해 보세요.</p>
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
                        <div className="ml-auto flex items-center gap-1">
                            {post.done !== undefined || post.legacy || blocked !== undefined
                                ? null
                                : (
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        disabled={completing}
                                        onClick={() =>
                                        {
                                            setCompleting(true);
                                            void onComplete().finally(() => setCompleting(false));
                                        }}
                                    >
                                        완료하기
                                    </Button>
                                )}
                            {chosen === undefined ? null : <Button variant="ghost" size="sm" nativeButton={false} render={<Link href={paths.session(chosen.sessionId)} />}>세션 열기</Button>}
                        </div>
                    </div>
                )}
            <div className="flex min-h-0 flex-1 flex-col">
                {chosen === undefined ? null : chosen.lines === undefined ? <ThreadTranscript key={chosen.sessionId} sessionId={chosen.sessionId} viewOnly={viewOnly} /> : <CoordinatorLines lines={chosen.lines} names={names} />}
            </div>
            <div className="p-3">
                {post.legacy
                    ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">이 스레드는 세션 화면에서 이어 말해요.</p>
                    : (blocked ?? <ChannelComposer label="답글" {...composer} onSubmit={onReply} />)}
            </div>
        </div>
    );
}
