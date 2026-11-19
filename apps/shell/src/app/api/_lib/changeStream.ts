import { changeBus, followLog, type KernelConfig } from "@os-playground/kernel";

import { LOG_PAGE, resumedCursor, resumeStep, stepOf, streamLine } from "@/lib/changeCursor";

import { checkDelay, nextSignal } from "./channelDigest";

/**
 * 「바뀌었다」는 신호(SSE)의 흐름 하나(2026-11-12, 커서는 2026-11-19). 채널(`/api/channels/[kind]/[id]/changes`) · 셸 둘레(`/api/changes`) · 앱 화면 댓글이 함께 쓴다.
 * 화면은 그린 값의 지문(`?since=`)을 싣고 열고, 서버는 지금 지문이 그와 다를 때만 새 지문을 한 줄 보낸다. 화면은 신호를 받으면 `router.refresh()` 한다.
 *
 * ⚠ **기본은 값을 싣지 않고 지문만 보낸다.** 지문은 호출하는 쪽이 들어온 사람의 쿠키로 창구를 다시 호출해 짓는다(`digestNow`). 볼 수 없게 되면 404 의 지문으로 바뀐다.
 *    값이 작고 받은 쪽이 따로 호출하면 늦어지는 흐름만 `data` 로 값을 싣는다(앱 화면 댓글, `/api/sessions/[id]/comments/changes`). 그때도 값은 창구의 처리기를 그대로 호출해 지은 것이다.
 * ⚠ **시계로 지문을 짓지 않는다.** 그 조직의 로그(`docs/decisions/2026-11-19-조직마다-하나의-순서-있는-로그를-두고-신호와-스레드-끝-알림은-커서로-따라간다.md`)를 커서로 따라가
 *    흐름의 토픽(`topics`)과 겹치는 이벤트가 있을 때만 다시 짓고, 몰려도 `gapMs`(기본 1초)에 한 번만 짓는다(`checkDelay`). 커서 뒤를 읽는 때는 버스(`changeBus`)의
 *    알림이 올 때와 15초 ping 때다. 60초마다 지문을 통째로 다시 짓던 보정은 걷었다. 판정은 순수 함수(`lib/changeCursor.ts`)다.
 * ⚠ 줄의 `id:` 는 로그 번호다. 서버리스 함수의 시간이 다해 흐름이 끊기면 브라우저의 `EventSource` 가 `Last-Event-ID` 를 싣고 같은 주소로 다시 붙고, 그 번호 뒤에
 *    제 토픽이 있으면 곧바로 견준다. 처음 붙으면 커서는 지금 머리이고 붙자마자 한 번 견준다(그린 뒤 붙기 전의 쓰기). 「다시 맞추기」를 받으면 견주고 커서를 머리로 옮긴다.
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
const PING_MS = 15_000;

export const changeStream = (request: Request, kernel: KernelConfig, label: string, topics: ReadonlyArray<string>, digestNow: () => Promise<string | StreamValue>, gapMs: number = DIGEST_GAP_MS): Response =>
{
    const watching = new Set(topics);
    const resumed = resumedCursor(request.headers.get("last-event-id"));
    let last = new URL(request.url).searchParams.get("since") ?? "";
    let cursor = resumed ?? 0;
    let lastCheckedAt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let ping: ReturnType<typeof setInterval> | undefined;
    let following: Promise<void> = Promise.resolve();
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

            const send = (line: string): void =>
            {
                if (!closed)
                {
                    controller.enqueue(encoder.encode(line));
                }
            };

            const check = async (): Promise<void> =>
            {
                lastCheckedAt = Date.now();

                try
                {
                    const value = await digestNow();
                    const signal = nextSignal(last, typeof value === "string" ? value : value.digest);

                    if (signal !== undefined)
                    {
                        last = signal;
                        send(streamLine(cursor, typeof value === "string" ? signal : value.data));
                    }
                }
                catch (error)
                {
                    console.error(`[shell] 바뀐 것을 보다가 멈췄어요(${label})`, error);
                }
            };

            // ⚠ 이미 다시 짓기로 잡혀 있으면 더 잡지 않는다. 그 사이에 온 이벤트는 잡힌 한 번이 함께 받는다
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

            // ⚠ 커서 뒤를 읽는 일은 한 줄로 세운다. 알림과 ping 이 겹쳐도 같은 번호를 두 번 읽지 않는다
            const follow = (): Promise<void> =>
            {
                following = following.then(async () =>
                {
                    try
                    {
                        let more = true;

                        while (more && !closed)
                        {
                            const step = stepOf(cursor, await followLog(kernel, cursor, LOG_PAGE), watching);

                            cursor = step.cursor;
                            more = step.more;

                            if (step.rebuild)
                            {
                                schedule();
                            }
                        }
                    }
                    catch (error)
                    {
                        console.error(`[shell] 조직의 로그를 읽다가 멈췄어요(${label})`, error);
                    }
                });

                return following;
            };

            // ⚠ 머리를 먼저 읽고 커서를 정한 뒤에 따라간다. 처음 붙으면 커서는 지금 머리이고, 화면을 그린 뒤 붙기 전의 쓰기는 붙자마자 한 번 견주는 지문이 잡는다.
            //    다시 붙은 커서가 한 쪽보다 더 뒤처졌으면 로그를 읽지 않고 다시 맞춘다(`resumeStep`)
            following = followLog(kernel, 0, 0).then((read) =>
            {
                const plan = resumed === undefined ? { cursor: read.head, rebuild: true } : resumeStep(resumed, read.head);

                cursor = plan?.cursor ?? cursor;

                if (plan?.rebuild === true)
                {
                    schedule();
                }
            }, (error: unknown) =>
            {
                console.error(`[shell] 조직의 로그를 읽다가 멈췄어요(${label})`, error);
                close();
            });

            if (resumed !== undefined)
            {
                void follow();
            }

            // ⚠ 구독은 머리 읽기를 세운 뒤에 한다. 그 사이 알림이 와도 따라가기는 머리 읽기 뒤에 줄을 서서 커서 0 에서 읽지 않는다
            stop = changeBus().subscribe(kernel.tenantId, (seq) =>
            {
                if (seq > cursor)
                {
                    void follow();
                }
            });

            ping = setInterval(() =>
            {
                void follow().then(() => send(streamLine(cursor)));
            }, PING_MS);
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
