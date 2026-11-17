"use client";

import { startTransition } from "react";

import { refreshDelay } from "@/lib/refreshPlan";

/**
 * 바뀌었다는 신호가 호출하는 다시 그리기를 탭 하나에서 한 줄로 세운다(규칙은 `lib/refreshPlan.ts`). 셸 신호(`ShellLive`)와 채널 · 실행 기록 신호(`useChangeSignal`)가 함께 쓴다.
 *
 * ⚠ 신호마다 `router.refresh()` 를 곧바로 호출하면, 턴이 실행되는 동안 레이아웃 전체를 쉴 새 없이 다시 읽어 서버가 밀렸다(요청 하나가 10초를 넘기고 e2e 가 시간을 넘김).
 *    셸 신호와 채널 신호가 같은 쓰기에 함께 울려 같은 화면을 두 번 다시 읽기도 했다.
 * ⚠ 탭 하나의 상태라 모듈에 둔다. 요청마다의 값이 아니라 이 브라우저 탭의 시계다.
 */
let timer: ReturnType<typeof setTimeout> | undefined;
let lastAt: number | undefined;

export const scheduleRefresh = (refresh: () => void): void =>
{
    if (timer !== undefined)
    {
        return;
    }

    timer = setTimeout(() =>
    {
        timer = undefined;
        lastAt = Date.now();
        startTransition(refresh);
    }, refreshDelay(Date.now(), lastAt));
};
