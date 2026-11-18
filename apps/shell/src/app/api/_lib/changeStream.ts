import { changeBus } from "@os-playground/kernel";

import { checkDelay, nextSignal } from "./channelDigest";

/**
 * 「바뀌었다」는 신호(SSE)의 흐름 하나(2026-11-12). 채널(`/api/channels/[kind]/[id]/changes`)과 배포된 에이전트의 실행 기록(`/api/instances/[id]/runs/changes`)이 함께 쓴다.
 * 화면은 그린 값의 지문(`?since=`)을 싣고 열고, 서버는 지금 지문이 그와 다를 때만 새 지문을 한 줄 보낸다. 화면은 신호를 받으면 `router.refresh()` 한다.
 *
 * ⚠ **기본은 값을 싣지 않고 지문만 보낸다.** 지문은 호출하는 쪽이 들어온 사람의 쿠키로 창구를 다시 호출해 짓는다(`digestNow`). 볼 수 없게 되면 404 의 지문으로 바뀐다.
 *    값이 작고 받은 쪽이 따로 호출하면 늦어지는 흐름만 `data` 로 값을 싣는다(앱 화면 댓글, `/api/sessions/[id]/comments/changes`). 그때도 값은 창구의 처리기를 그대로 호출해 지은 것이다.
 * ⚠ **시계로 묻지 않는다.** 그 조직에 지켜보는 쓰기가 있었다는 알림(커널의 `changeBus`)이 올 때만 다시 짓고, 알림이 몰려도 `gapMs`(기본 1초)에 한 번만 짓는다(`checkDelay`).
 *    놓친 알림을 받쳐 60초마다 한 번 다시 견준다. 15초마다 빈 줄(`: ping`)을 보낸다.
 * ⚠ 서버리스 함수의 시간이 다해 흐름이 끊기면 브라우저의 `EventSource` 가 같은 주소로 다시 붙고, 붙자마자 한 번 견준다.
 * 신호 창구가 지문을 지을 때 들어온 사람의 쿠키로 창구를 호출하는 길(`callerFor`)도 여기 둔다.
 */
/** 값을 싣는 흐름의 지금 값. `digest` 가 화면이 아는 지문(`?since=`)과 다를 때 `data` 를 한 줄로 보낸다 */
export interface StreamValue
{
    readonly digest: string;
    readonly data: string;
}

const encoder = new TextEncoder();
/** 알림이 몰려도 지문을 다시 짓는 사이의 기본값. 흐름마다 줄일 수 있다 */
const DIGEST_GAP_MS = 1000;
const FALLBACK_MS = 60_000;
const PING_MS = 15_000;

export const changeStream = (request: Request, tenantId: string, label: string, digestNow: () => Promise<string | StreamValue>, gapMs: number = DIGEST_GAP_MS): Response =>
{
    let last = new URL(request.url).searchParams.get("since") ?? "";
    let lastCheckedAt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let fallback: ReturnType<typeof setInterval> | undefined;
    let ping: ReturnType<typeof setInterval> | undefined;
    let stop = (): void => undefined;
    let closed = false;

    // ⚠ 끊는 길이 둘(요청이 끊김 · 브라우저가 흐름을 버림)이라 정리는 이 하나로 모은다. 두 번 불려도 한 번만 정리한다
    const release = (): boolean =>
    {
        if (closed)
        {
            return false;
        }

        closed = true;
        stop();
        clearTimeout(timer);
        clearInterval(fallback);
        clearInterval(ping);

        return true;
    };

    const stream = new ReadableStream<Uint8Array>({
        start(controller)
        {
            const close = (): void =>
            {
                if (release())
                {
                    controller.close();
                }
            };

            const check = async (): Promise<void> =>
            {
                lastCheckedAt = Date.now();

                try
                {
                    const value = await digestNow();
                    const signal = nextSignal(last, typeof value === "string" ? value : value.digest);

                    if (!closed && signal !== undefined)
                    {
                        last = signal;
                        controller.enqueue(encoder.encode(`data: ${typeof value === "string" ? signal : value.data}\n\n`));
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

            stop = changeBus().subscribe(tenantId, schedule);
            schedule();
            fallback = setInterval(schedule, FALLBACK_MS);
            ping = setInterval(() => controller.enqueue(encoder.encode(": ping\n\n")), PING_MS);
            request.signal.addEventListener("abort", close);
        },
        cancel()
        {
            release();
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

/** 들어온 사람의 쿠키를 실어 창구의 처리기를 서버 안에서 호출하는 길. 신호 창구가 지문을 지을 때 쓴다 */
export const callerFor = (request: Request) =>
{
    const cookie = request.headers.get("cookie") ?? "";

    return <P>(handler: (request: Request, context: { readonly params: Promise<P> }) => Promise<Response>, path: string, params: P): Promise<Response> =>
        handler(new Request(new URL(path, request.url), { headers: { cookie } }), { params: Promise.resolve(params) });
};
