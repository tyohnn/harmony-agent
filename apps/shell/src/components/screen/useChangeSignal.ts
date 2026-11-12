"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { scheduleRefresh } from "./scheduleRefresh";

/**
 * 「바뀌었다」는 신호(SSE)를 구독한다(`app/api/_lib/changeStream.ts`). 신호가 오면 서버가 화면을 다시 그린다(`router.refresh()`).
 *
 * ⚠ **값을 받지 않고 신호만 받는다.** 그릴 값은 서버 컴포넌트가 읽는다(`.claude/rules/data-fetching.md`). 이 효과는 바깥 시스템(SSE)의 구독이다.
 * ⚠ 주소에는 화면이 그린 값의 지문(`?since=`)을 싣는다. 다시 그리면 지문이 바뀌어 새 지문으로 다시 붙고, 서버는 그 지문과 다를 때만 알린다.
 * ⚠ 다시 그리기는 창 하나에서 한 줄로 세운다(`scheduleRefresh`: 가까운 신호를 모으고 사이를 띄운다).
 * ⚠ 다시 그리기는 transition 이라 이미 선 화면을 기다리는 얼굴로 되돌리지 않는다. 입력칸에 쓰던 말 · 연 탭도 그대로다.
 */
export function useChangeSignal(url: string): void
{
    const router = useRouter();

    useEffect(() =>
    {
        const source = new EventSource(url);

        source.onmessage = () => scheduleRefresh(() => router.refresh());

        return () => source.close();
    }, [url, router]);
}
