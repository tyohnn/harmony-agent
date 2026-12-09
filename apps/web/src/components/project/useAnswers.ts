"use client";

import { startTransition, useState } from "react";

import type { Answers, Decision } from "@os-playground/session";

import { answerPermissionAction, answerQuestionAction } from "@/app/(app)/_lib/sessionActions";
import { lockAnswer, settleAnswer, type AnswerLocks } from "@/lib/answers";

/**
 * 세션 하나의 승인 · 객관식 카드에 답하는 손잡이. 세션 화면(`SessionScreen`)과 같은 규칙이다: 답을 넘긴 카드는 이벤트가 거둘 때까지 잠근다(`lib/answers.ts`).
 * 프로젝트 화면의 가운데(코디네이터 세션)와 오른쪽에서 연 세션이 함께 쓴다.
 */
export interface AnswerHandle
{
    readonly answer: (requestId: string, decision: Decision) => void;
    readonly answerQuestion: (requestId: string, answers: Answers | undefined) => void;
    readonly answering: AnswerLocks;
    readonly failure: string | null;
}

const FAILED = "답을 넘기지 못했어요. 이미 답한 질문일 수 있어요.";

export function useAnswers(sessionId: string): AnswerHandle
{
    const [answering, setAnswering] = useState<AnswerLocks>(new Set());
    const [failure, setFailure] = useState<string | null>(null);

    const run = (requestId: string, send: () => Promise<{ readonly ok: boolean }>): void =>
    {
        const locked = lockAnswer(answering, requestId);

        if (locked === undefined)
        {
            return;
        }

        setAnswering(locked);
        startTransition(async () =>
        {
            const sent = await send();

            setAnswering((current) => settleAnswer(current, requestId, sent.ok));
            setFailure(sent.ok ? null : FAILED);
        });
    };

    return {
        answer: (requestId, decision) => run(requestId, () => answerPermissionAction(sessionId, requestId, decision)),
        answerQuestion: (requestId, answers) => run(requestId, () => answerQuestionAction(sessionId, requestId, answers)),
        answering,
        failure,
    };
}
