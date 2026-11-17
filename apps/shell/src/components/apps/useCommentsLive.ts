"use client";

import { useEffect, useRef } from "react";

import type { CommentsSnapshot } from "@/lib/commentsApi";
import { commentsFrameOf } from "@/lib/commentsApi";
import { paths } from "@/lib/paths";

/**
 * 그 세션의 화면 댓글이 바뀌었다는 신호를 구독한다(`GET /api/sessions/[id]/comments/changes`, SSE, 2026-11-12). 신호에는 새 버전과 스레드 줄이 담겨 오고, `onChange` 가 받는다.
 *
 * ⚠ 이 효과는 바깥 시스템(SSE)의 구독이다. 시계로 묻지 않는다. 읽으려고 따로 창구를 호출하지도 않는다(신호가 값을 담는 이유는 `lib/commentsApi.ts` 의 `commentsFrameOf`).
 * ⚠ 화면이 그린 스레드 줄의 버전(`version`)을 담아 연다. 서버는 그 버전과 다를 때만 알린다. 흐름이 끊겨 `EventSource` 가 같은 주소로 다시 붙으면 서버가 지금 값과 비교해
 *    그사이 바뀐 것을 다시 보낸다(같은 값이 한 번 더 올 수 있고, 스레드가 같으면 화면은 다시 그려지지 않는다).
 * ⚠ 구독할지(`on`)는 `liveWanted` 가 정한다. 켜져 있지 않으면 흐름을 열지 않는다.
 */
export const useCommentsLive = (sessionId: string | undefined, version: string | undefined, on: boolean, onChange: (snapshot: CommentsSnapshot) => void): void =>
{
    // ⚠ 알린 값마다 흐름을 다시 열지 않는다. 열 때의 버전과 받는 쪽은 ref 로 들고, 흐름은 켜고 끌 때와 세션이 바뀔 때만 다시 연다
    const latest = useRef({ version, onChange });

    useEffect(() =>
    {
        latest.current = { version, onChange };
    }, [version, onChange]);

    const open = on && sessionId !== undefined && version !== undefined;

    useEffect(() =>
    {
        if (!open || sessionId === undefined)
        {
            return undefined;
        }

        const source = new EventSource(paths.sessionCommentChangesApi(sessionId, latest.current.version ?? ""));

        source.onmessage = (event: MessageEvent<string>) =>
        {
            const snapshot = commentsFrameOf(event.data);

            if (snapshot !== undefined)
            {
                latest.current.onChange(snapshot);
            }
        };

        return () => source.close();
    }, [open, sessionId]);
};
