import { changeBus, type KernelConfig } from "@os-playground/kernel";

import { checkDelay, nextSignal } from "./channelDigest";

/**
 * 「바뀌었다」 신호의 흐름(SSE) 하나를 짓는다(2026-11-12). 화면은 그린 값의 지문(`?since=`)을 싣고 열고, `read()` 가 돌려준 지금 값의 지문이 그와 다를 때마다
 * 새 지문을 한 줄 보낸다. 신호를 받은 화면은 `router.refresh()` 로 서버가 다시 그리게 한다(`.claude/rules/data-fetching.md`). 채널의 신호 창구와 같은 방식이다.
 *
 * ⚠ **기본은 값을 싣지 않고 지문만 보낸다.** 화면이 그릴 값은 늘 서버 컴포넌트가 창구를 불러 읽으므로 그리는 길이 하나다. 값이 작고 받은 쪽이 따로 부르면 늦어지는 흐름만
 *    `data` 로 값을 싣는다(댓글). 그때도 값은 창구의 처리기를 그대로 불러 지은 것이다.
 * ⚠ **시계로 묻지 않는다.** 그 조직에 닿는 쓰기가 있었다는 알림(커널의 `changeBus`, 운영은 Supabase Broadcast)이 올 때만 `read()` 를 다시 부르고,
 *    알림이 몰려도 `gapMs`(기본 1초)에 한 번만 부른다(`checkDelay`). 알림을 놓쳤을 때를 받쳐 60초마다 한 번 다시 견준다. 15초마다 빈 줄(`: ping`)을 보낸다.
 * ⚠ 서버리스 함수의 시간이 다해 흐름이 끊기면 브라우저의 `EventSource` 가 같은 주소로 다시 붙고, 붙자마자 한 번 견준다.
 */
/** 지금 값. `digest` 가 화면이 아는 지문(`?since=`)과 다를 때 신호를 보내고, `data` 가 있으면 그 글을 싣는다(없으면 지문만 싣는다) */
export interface StreamValue
{
    readonly digest: string;
    readonly data?: string;
}

const encoder = new TextEncoder();
/** 알림이 몰려도 지문을 다시 짓는 간격의 기본값(ms). 흐름마다 줄일 수 있다 */
const GAP_MS = 1000;
const FALLBACK_MS = 60_000;
const PING_MS = 15_000;

export const changeStream = (request: Request, kernel: KernelConfig, read: () => Promise<StreamValue>, label: string, gapMs: number = GAP_MS): Response =>
{
    let last = new URL(request.url).searchParams.get("since") ?? "";
    let lastCheckedAt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let fallback: ReturnType<typeof setInterval> | undefined;
    let ping: ReturnType<typeof setInterval> | undefined;
    let stop = (): void => undefined;
    let closed = false;

    const stream = new ReadableStream<Uint8Array>({
        start(controller)
        {
            const close = (): void =>
            {
                if (closed)
                {
                    return;
                }

                closed = true;
                stop();
                clearTimeout(timer);
                clearInterval(fallback);
                clearInterval(ping);
                controller.close();
            };

            const check = async (): Promise<void> =>
            {
                lastCheckedAt = Date.now();

                try
                {
                    const value = await read();
                    const signal = nextSignal(last, value.digest);

                    if (!closed && signal !== undefined)
                    {
                        last = signal;
                        controller.enqueue(encoder.encode(`data: ${value.data ?? signal}\n\n`));
                    }
                }
                catch (error)
                {
                    console.error(`[shell] 바뀐 것을 보다가 멈췄어요(${label})`, error);
                }
            };

            // ⚠ 이미 다시 짓기로 잡혀 있으면 더 잡지 않는다. 그 사이에 온 알림은 잡힌 한 번이 함께 받는다
            const schedule = (): void =>
            {
                if (closed || timer !== undefined)
                {
                    return;
                }

                timer = setTimeout(() =>
                {
                    timer = undefined;
                    void check();
                }, checkDelay(lastCheckedAt, Date.now(), gapMs));
            };

            stop = changeBus().subscribe(kernel.tenantId, schedule);
            schedule();
            fallback = setInterval(schedule, FALLBACK_MS);
            ping = setInterval(() => controller.enqueue(encoder.encode(": ping\n\n")), PING_MS);
            request.signal.addEventListener("abort", close);
        },
        cancel()
        {
            closed = true;
            stop();
            clearTimeout(timer);
            clearInterval(fallback);
            clearInterval(ping);
        },
    });

    return new Response(stream, {
        headers: {
            "content-type": "text/event-stream; charset=utf-8",
            "cache-control": "no-cache, no-transform",
            connection: "keep-alive",
        },
    });
};
