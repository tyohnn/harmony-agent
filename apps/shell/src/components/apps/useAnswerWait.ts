"use client";

import { useEffect, useState } from "react";

import { ANSWER_WAIT_MS } from "@/lib/commentLive";

/**
 * 댓글로 멘션한 에이전트의 답을 기다리는 기한(2026-11-12, 2b). 턴이 끝났는데(`busy` 가 꺼졌는데) 아직 답을 기다리는 스레드가 있으면 기한(`ANSWER_WAIT_MS`)을 한 번 재고,
 * 그 안에 답이 달리지 않으면 `waited` 가 켜진다(`answerState` 가 「답하지 못했어요」로 읽는다).
 *
 * ⚠ **답을 다시 읽지 않는다.** 답이 달리면 세션 단위 신호(`useCommentsLive`)가 서버가 다시 그리게 하고, 그러면 `awaiting` 이 꺼져 기한이 거둬진다.
 *    기한은 시계로 창구를 다시 호출하는 것이 아니라 답이 오지 않는 것(이벤트가 없는 것)을 측정하는 한 번의 타이머다.
 * ⚠ 새 턴이 시작하거나 끝나면 처음부터 측정한다.
 */
export const useAnswerWait = (awaiting: boolean, busy: boolean): { readonly waited: boolean } =>
{
    const [waited, setWaited] = useState(false);
    const settling = awaiting && !busy;

    useEffect(() =>
    {
        setWaited(false);

        if (!settling)
        {
            return undefined;
        }

        const timer = setTimeout(() => setWaited(true), ANSWER_WAIT_MS);

        return () => clearTimeout(timer);
    }, [settling]);

    return { waited: settling && waited };
};
