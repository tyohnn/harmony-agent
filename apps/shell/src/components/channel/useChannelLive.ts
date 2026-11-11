"use client";

import { startTransition, useEffect } from "react";
import { useRouter } from "next/navigation";

import type { ChannelKind } from "@/lib/channelApi";
import { paths } from "@/lib/paths";

/**
 * 채널이 바뀌었다는 신호를 구독한다(`GET …/changes`, SSE). 신호가 오면 서버가 채널을 다시 그린다(`router.refresh()`).
 *
 * ⚠ **값을 받지 않고 신호만 받는다.** 그릴 값은 서버 컴포넌트가 읽는다(`.claude/rules/data-fetching.md`). 이 효과는 바깥 시스템(SSE)의 구독이다.
 * ⚠ 화면이 그린 값의 지문(`digest`)을 싣고 연다. 다시 그리면 지문이 바뀌어 새 지문으로 다시 붙고, 서버는 그 지문과 다를 때만 알린다.
 * ⚠ 다시 그리기는 transition 이라 이미 선 화면을 기다리는 얼굴로 되돌리지 않는다. 입력칸에 쓰던 말 · 연 탭 · 스레드 칸도 그대로다.
 */
export function useChannelLive(kind: ChannelKind, id: string, digest: string): void
{
    const router = useRouter();

    useEffect(() =>
    {
        const source = new EventSource(paths.channelChangesApi(kind, id, digest));

        source.onmessage = () => startTransition(() => router.refresh());

        return () => source.close();
    }, [kind, id, digest, router]);
}
