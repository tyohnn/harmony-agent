"use client";

import { startTransition, useEffect } from "react";
import { useRouter } from "next/navigation";

import { paths } from "@/lib/paths";

/**
 * 그 세션의 화면 댓글이 바뀌었다는 신호를 구독한다(`GET /api/sessions/[id]/comments/changes`, SSE, 2026-11-12). 신호가 오면 서버가 세션 화면을 다시 그린다(`router.refresh()`).
 *
 * ⚠ **값을 받지 않고 신호만 받는다.** 그릴 스레드는 서버 컴포넌트가 읽는다(`.claude/rules/data-fetching.md`). 이 효과는 바깥 시스템(SSE)의 구독이다. 시계로 묻지 않는다.
 * ⚠ 화면이 그린 스레드 줄의 버전(`version`)을 싣고 연다. 다시 그리면 버전이 바뀌어 새 버전으로 다시 붙고, 서버는 그 버전과 다를 때만 알린다.
 * ⚠ 다시 그리기는 transition 이라 이미 선 화면(연 스레드 · 쓰던 댓글)을 기다리는 얼굴로 되돌리지 않는다.
 * ⚠ 구독할지(`on`)는 `liveWanted` 가 정한다. 켜져 있지 않으면 흐름을 열지 않는다.
 */
export const useCommentsLive = (sessionId: string | undefined, version: string | undefined, on: boolean): void =>
{
    const router = useRouter();

    useEffect(() =>
    {
        if (!on || sessionId === undefined || version === undefined)
        {
            return undefined;
        }

        const source = new EventSource(paths.sessionCommentChangesApi(sessionId, version));

        source.onmessage = () => startTransition(() => router.refresh());

        return () => source.close();
    }, [on, sessionId, version, router]);
};
