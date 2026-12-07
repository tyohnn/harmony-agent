"use client";

import { startTransition, useEffect } from "react";
import { useRouter } from "next/navigation";

/** 수가 늘고 이만큼 조용하면 한 번 다시 읽는다. 이벤트가 한꺼번에 밀려와도(지난 이벤트를 흘려보낼 때) 한 번이다 */
const SETTLE_MS = 300;

/**
 * 서버가 그린 값을 다시 읽어야 할 때를 알리는 수(`lib/sessionRefresh.ts`)가 늘면 `router.refresh()` 로 서버가 세션 화면을 다시 그리게 한다.
 *
 * ⚠ 값을 받아 상태에 넣지 않는다. 그릴 값은 서버 컴포넌트가 읽는다(`.claude/rules/data-fetching.md`). 이 효과는 이벤트 흐름(SSE)이 알린 신호에 맞추는 것이다.
 * ⚠ 다시 그리기는 transition 이라 선 화면(대화 · 입력칸 · 연 사이드 패널)을 기다리는 얼굴로 되돌리지 않는다.
 * ⚠ 이벤트 흐름은 연 뒤 지난 이벤트부터 흘려보내므로, 턴을 마친 세션을 열면 한 번 다시 읽는다. 읽을 값이 없는 세션(`enabled` 가 아님)은 읽지 않는다.
 */
export const useServerRefresh = (signal: number, enabled: boolean): void =>
{
    const router = useRouter();

    useEffect(() =>
    {
        if (!enabled || signal === 0)
        {
            return undefined;
        }

        const timer = setTimeout(() => startTransition(() => router.refresh()), SETTLE_MS);

        return () => clearTimeout(timer);
    }, [signal, enabled, router]);
};
