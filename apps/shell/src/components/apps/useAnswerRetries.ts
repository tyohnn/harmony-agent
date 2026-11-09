"use client";

import { useEffect, useState } from "react";

/** 차례가 끝난 뒤 에이전트의 답을 다시 읽는 간격(ms) */
const ANSWER_RETRIES: ReadonlyArray<number> = [300, 1000, 2000, 4000];

/**
 * 댓글로 부른 에이전트의 답을 기다리며 다시 읽기(2026-11-09, 2b).
 *
 * ⚠ 커널은 차례가 끝났다는 사건을 낸 뒤에 답을 스레드에 단다(`turns.ts` 의 차례 끝). 그래서 차례가 끝났는데(`busy` 가 꺼졌는데) 아직 답을 기다리는
 *    스레드가 있으면 잠시 뒤 몇 번 더 읽는다. 다 읽고도 답이 없으면 그 차례는 답하지 못한 것이다(`gaveUp`). 실패하거나 멈춘 차례는 답을 달지 않는다.
 * ⚠ 새 차례가 시작하거나 끝나면 처음부터 다시 센다.
 */
export const useAnswerRetries = (awaiting: boolean, busy: boolean, reload: () => Promise<void>): { readonly gaveUp: boolean } =>
{
    const [retries, setRetries] = useState(0);

    useEffect(() =>
    {
        setRetries(0);
    }, [busy]);

    const pending = awaiting && !busy;

    useEffect(() =>
    {
        if (!pending || retries >= ANSWER_RETRIES.length)
        {
            return undefined;
        }

        const timer = setTimeout(() =>
        {
            setRetries((count) => count + 1);
            void reload();
        }, ANSWER_RETRIES[retries]);

        return () => clearTimeout(timer);
    }, [pending, retries, reload]);

    return { gaveUp: pending && retries >= ANSWER_RETRIES.length };
};
