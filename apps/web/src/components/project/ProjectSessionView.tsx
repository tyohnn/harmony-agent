"use client";

import { startTransition, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { ConversationSkeleton } from "@os-playground/blocks/conversation";
import { Button } from "@os-playground/ui/components/button";
import { ArrowLeft, CircleCheck } from "@os-playground/ui/icons";
import { fold, isBusy, type TurnOptions } from "@os-playground/session";

import { replyInThreadAction } from "@/app/(app)/_lib/channelActions";
import { completeSessionAction, interruptAction, removeQueuedAction, sendQueuedNowAction } from "@/app/(app)/_lib/sessionActions";
import { ViewOnlyNote } from "@/components/channel/ViewOnlyNote";
import { Composer } from "@/components/composer/Composer";
import { storedOptions, storeOptions } from "@/components/session/turnOptions";
import { Transcript } from "@/components/transcript/Transcript";
import { paths } from "@/lib/paths";
import { useSessionEvents } from "@/lib/useSessionEvents";
import { useViewer } from "@/lib/useViewer";

import { useAnswers } from "./useAnswers";

/**
 * 오른쪽 칸에 연 세션 하나(2026-11-17). 「세션」 탭의 줄을 누르면 그 세션의 대화가 이벤트로 서고, 승인 · 객관식 카드에 그 자리에서 답한다.
 * 아래 입력칸의 말은 그 세션이 선 스레드에 답으로 남아 맡은 에이전트가 받는다(`replyInThreadAction`, 끝난 스레드면 다시 연다).
 * 머리의 「완료하기」는 그 세션을 끝낸다(`completeSessionAction`, 2026-12-09). 뿌리 메시지 아래 선 세션은 아직 뿌리째 끝내 코디네이터에게 알린다. 묶음은 채널의 신호로 따라와 「해결됨」으로 옮겨 간다.
 *
 * ⚠ 바뀐 파일 · 백그라운드 작업을 보려면 「전체 화면으로 열기」로 세션 화면에 간다. 「바뀐 파일」 카드를 눌러도 그 세션 화면으로 간다.
 * ⚠ 첨부는 아직 스레드의 답으로 보내지 못한다. 첨부가 있으면 보내지 않고 알린다.
 * ⚠ 다른 사람이 만든 프로젝트는 보기만 한다(2026-11-18, `viewOnly`). 입력칸 대신 「보기만 할 수 있어요」가 서고 「완료하기」와 승인 단추가 없다.
 */
export function ProjectSessionTitle({ title, onBack }: { readonly title: string; readonly onBack: () => void })
{
    return (
        <span className="flex min-w-0 items-center gap-1">
            <Button variant="ghost" size="icon-sm" aria-label="세션 목록으로" onClick={onBack}><ArrowLeft aria-hidden /></Button>
            <span className="truncate">{title}</span>
        </span>
    );
}

export function ProjectSessionOpen({ sessionId, completable, viewOnly = false }: {
    readonly sessionId: string;
    /** 다른 사람이 만든 프로젝트라 보기만 한다. 「완료하기」를 세우지 않는다 */
    readonly viewOnly?: boolean;
    /** 「완료하기」를 세운다. 끝난 세션과 작업의 세션(작업 머리의 「완료하기」가 같은 일을 한다)은 세우지 않는다 */
    readonly completable: boolean;
})
{
    const [pending, startComplete] = useTransition();

    return (
        <>
            {!completable || viewOnly
                ? null
                : (
                    <Button variant="ghost" size="sm" disabled={pending} onClick={() => startComplete(async () => void (await completeSessionAction(sessionId)))}>
                        <CircleCheck aria-hidden />완료하기
                    </Button>
                )}
            <OpenFull sessionId={sessionId} />
        </>
    );
}

/** 세션 화면으로 간다. 머리의 「크게 보기」와 글리프가 같아 글자로 세운다 */
function OpenFull({ sessionId }: { readonly sessionId: string })
{
    return <Button variant="ghost" size="sm" nativeButton={false} render={<Link href={paths.session(sessionId)} />}>전체 화면으로 열기</Button>;
}

function ReplyDock({ sessionId, threadId, agent, busy }: { readonly sessionId: string; readonly threadId: string; readonly agent: string | undefined; readonly busy: boolean })
{
    const [options, setOptions] = useState<TurnOptions>(storedOptions);
    const [excerpts, setExcerpts] = useState<ReadonlyArray<string>>([]);
    const [failure, setFailure] = useState<string | null>(null);

    return (
        <div className="flex shrink-0 flex-col gap-2 px-3 pb-3">
            {failure === null ? null : <p role="alert" className="text-[length:var(--ui-text-xs)] text-destructive">{failure}</p>}
            <Composer
                busy={busy}
                options={options}
                onOptionsChange={(next) =>
                {
                    setOptions(next);
                    storeOptions(next);
                }}
                excerpts={excerpts}
                onExcerptsChange={setExcerpts}
                connectors={[]}
                {...(agent === undefined ? {} : { idlePlaceholder: `${agent}에게 답하기` })}
                onInterrupt={() => startTransition(async () => void (await interruptAction(sessionId)))}
                onSubmit={async (draft) =>
                {
                    if (draft.uploads.length > 0)
                    {
                        setFailure("세션에는 아직 파일을 붙여 답할 수 없어요. 글만 보내 주세요.");

                        return false;
                    }

                    const text = [...excerpts.map((excerpt) => `> ${excerpt}`), draft.text].join("\n\n");
                    const sent = await replyInThreadAction(threadId, text, options);

                    setFailure(sent.ok ? null : sent.error);

                    if (sent.ok)
                    {
                        setExcerpts([]);
                    }

                    return sent.ok;
                }}
            />
        </div>
    );
}

export function ProjectSessionView({ sessionId, threadId, agent, viewOnly = false }: {
    readonly sessionId: string;
    /** 다른 사람이 만든 프로젝트라 보기만 한다. 입력칸 대신 「보기만 할 수 있어요」가 선다 */
    readonly viewOnly?: boolean;
    /** 그 세션이 선 스레드. 모르면 입력칸을 세우지 않는다 */
    readonly threadId: string | undefined;
    readonly agent: string | undefined;
})
{
    const router = useRouter();
    const { events, lost } = useSessionEvents(sessionId);
    const viewer = useViewer();
    const view = useMemo(() => fold(events.map((timed) => timed.event)), [events]);
    const answers = useAnswers(sessionId);

    if (lost)
    {
        return <p className="px-4 py-3 text-[length:var(--ui-text-sm)] text-muted-foreground">세션을 찾을 수 없어요.</p>;
    }

    if (events.length === 0)
    {
        return <div className="px-4 py-6"><ConversationSkeleton /></div>;
    }

    return (
        <div className="flex h-full min-h-0 flex-col">
            {answers.failure === null ? null : <p role="alert" className="px-4 pt-2 text-[length:var(--ui-text-xs)] text-destructive">{answers.failure}</p>}
            <div className="flex min-h-0 flex-1 flex-col">
                <Transcript
                    view={view}
                    {...(viewer === undefined ? {} : { viewer })}
                    viewOnly={viewOnly}
                    actions={{
                        answer: answers.answer,
                        answerQuestion: answers.answerQuestion,
                        answering: answers.answering,
                        openChanges: () => router.push(paths.session(sessionId)),
                        sendNow: (queueId) => startTransition(async () => void (await sendQueuedNowAction(sessionId, queueId))),
                        removeQueued: (queueId) => startTransition(async () => void (await removeQueuedAction(sessionId, queueId))),
                        reply: () => undefined,
                        sessionFile: (path) => paths.fileRawApi(sessionId, path),
                        openBackground: () => router.push(paths.session(sessionId)),
                    }}
                />
            </div>
            {viewOnly
                ? <div className="shrink-0 px-3 pb-3"><ViewOnlyNote /></div>
                : threadId === undefined ? null : <ReplyDock sessionId={sessionId} threadId={threadId} agent={agent} busy={isBusy(view)} />}
        </div>
    );
}
