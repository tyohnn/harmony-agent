"use client";

import { useEffect, useRef } from "react";

import { paths } from "@/lib/paths";

/**
 * 그 세션의 화면 댓글이 바뀌었다는 신호를 구독한다(`GET /api/sessions/[id]/comments/changes`, SSE, 2026-11-12). 신호가 오면 `onSignal` 이 댓글을 다시 읽는다.
 *
 * ⚠ **값을 받지 않고 신호만 받는다.** 신호에는 새 버전의 지문만 실리고, 스레드는 창구(`lib/commentsRead.ts`)가 읽는다. 이 효과는 바깥 시스템(SSE)의 구독이다. 시계로 묻지 않는다.
 * ⚠ 화면이 그린 스레드 줄의 버전(`version`)을 싣고 연다. 다시 읽으면 버전이 바뀌어 새 버전으로 다시 붙고, 서버는 그 버전과 다를 때만 알린다.
 * ⚠ 구독할지(`on`)는 `liveWanted` 가 정한다. 켜져 있지 않으면 흐름을 열지 않는다.
 * ⚠ 읽는 중에 신호가 또 오면 끝난 뒤 한 번 더 읽는다. 앞선 읽기가 끝나기 전에 겹쳐 읽지 않아 늦게 온 옛 답이 새 답을 덮지 않는다.
 */
export const useCommentsLive = (sessionId: string | undefined, version: string | undefined, on: boolean, onSignal: () => Promise<void>): void =>
{
    const latest = useRef(onSignal);

    useEffect(() =>
    {
        latest.current = onSignal;
    }, [onSignal]);

    useEffect(() =>
    {
        if (!on || sessionId === undefined || version === undefined)
        {
            return undefined;
        }

        const source = new EventSource(paths.sessionCommentChangesApi(sessionId, version));
        let reading = false;
        let again = false;

        const read = (): void =>
        {
            if (reading)
            {
                again = true;

                return;
            }

            reading = true;
            void latest.current().finally(() =>
            {
                reading = false;

                if (again)
                {
                    again = false;
                    read();
                }
            });
        };

        source.onmessage = read;

        return () => source.close();
    }, [on, sessionId, version]);
};
