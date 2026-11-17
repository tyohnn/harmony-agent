"use client";

import { startTransition, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { ConversationSkeleton } from "@os-playground/blocks/conversation";
import { Button } from "@os-playground/ui/components/button";
import { ArrowLeft, ExternalLink } from "@os-playground/ui/icons";
import { fold } from "@os-playground/session";

import { removeQueuedAction, sendQueuedNowAction } from "@/app/(app)/_lib/sessionActions";
import { Transcript } from "@/components/transcript/Transcript";
import { paths } from "@/lib/paths";
import { useSessionEvents } from "@/lib/useSessionEvents";
import { useViewer } from "@/lib/useViewer";

import { useAnswers } from "./useAnswers";

/**
 * 오른쪽 칸에 연 세션 하나(2026-11-17). 「세션」 탭의 줄을 누르면 그 세션의 대화가 이벤트로 서고, 승인 · 객관식 카드에 그 자리에서 답한다.
 *
 * ⚠ 입력칸은 두지 않는다. 이어 말하거나 바뀐 파일 · 백그라운드 작업을 보려면 「전체 화면으로 열기」로 세션 화면에 간다.
 *    「바뀐 파일」 카드를 눌러도 그 세션 화면으로 간다.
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

export function ProjectSessionOpen({ sessionId }: { readonly sessionId: string })
{
    return (
        <Button variant="ghost" size="icon-sm" aria-label="전체 화면으로 열기" nativeButton={false} render={<Link href={paths.session(sessionId)} />}>
            <ExternalLink aria-hidden />
        </Button>
    );
}

export function ProjectSessionView({ sessionId }: { readonly sessionId: string })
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
            <Transcript
                view={view}
                {...(viewer === undefined ? {} : { viewer })}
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
    );
}
