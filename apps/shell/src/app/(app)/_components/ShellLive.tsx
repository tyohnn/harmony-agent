"use client";

import { use, useEffect } from "react";
import { useRouter } from "next/navigation";

import { scheduleRefresh } from "@/components/screen/scheduleRefresh";
import { paths } from "@/lib/paths";
import type { ShellSnapshot } from "@/lib/shellView";

/**
 * 셸 둘레(「내 활동」 배지 · 사이드바 목록 · 받은편지함)가 바뀌었다는 신호를 구독한다(`GET /api/changes`, SSE). 신호가 오면 서버가 셸을 다시 그린다(`router.refresh()`).
 *
 * ⚠ **값을 받지 않고 신호만 받는다.** 그릴 값은 서버가 읽는다(`.claude/rules/data-fetching.md`). 이 효과는 바깥 시스템(SSE)의 구독이다. 시계로 창구를 호출하지 않는다.
 * ⚠ 셸이 그린 값의 지문(`digest`)을 담아 연다. 다시 그리면 지문이 바뀌어 새 지문으로 다시 붙고, 서버는 그 지문과 다를 때만 알린다.
 * ⚠ 다시 그리기는 채널 · 실행 기록의 신호와 한 줄로 세운다(`scheduleRefresh`).
 * ⚠ 다시 그리기는 transition 이라 이미 선 화면을 기다리는 얼굴로 되돌리지 않는다. 입력칸에 쓰던 말 · 연 탭 · 스레드 칸도 그대로다.
 */
function Subscription({ digest }: { readonly digest: string })
{
    const router = useRouter();

    useEffect(() =>
    {
        const source = new EventSource(paths.changesApi(digest));

        source.onmessage = () => scheduleRefresh(() => router.refresh());

        return () => source.close();
    }, [digest, router]);

    return null;
}

export function ShellLive({ shell }: { readonly shell: Promise<ShellSnapshot> })
{
    return <Subscription digest={use(shell).digest} />;
}
