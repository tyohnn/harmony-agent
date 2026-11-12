import { changeBus } from "@os-playground/kernel";

import { checkDelay, nextSignal } from "../../../../_lib/channelDigest";
import { channelScopeOf } from "../../../../_lib/channels";
import { channelSnapshot, type ChannelKind, type RouteCaller } from "../../../../_lib/channelSnapshot";
import { asPerson } from "../../../../_lib/kernel";

/**
 * 채널이 바뀌었다는 신호(SSE). 화면은 그린 값의 지문(`?since=`)을 싣고 열고, 서버가 지금 값의 지문이 그와 다를 때마다 새 지문을 한 줄 보낸다.
 * 신호를 받은 화면은 `router.refresh()` 로 서버가 다시 그리게 한다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ **값을 싣지 않고 지문만 보낸다.** 화면이 그릴 값은 늘 서버 컴포넌트가 창구를 불러 읽으므로 그리는 길이 하나다.
 * ⚠ 지금 값은 채널 · 파일 · 계획 창구를 그대로 불러 짓는다(`channelSnapshot`). 들어온 사람의 쿠키를 실으므로, 볼 수 없게 되면 404 의 지문으로 바뀌어
 *    화면이 다시 그리며 「채널이 없어요」로 선다.
 * ⚠ **시계로 묻지 않는다(2026-11-11).** 그 조직에 채널에 닿는 쓰기가 있었다는 알림(커널의 `changeBus`, 운영은 Supabase Broadcast)이 올 때만 다시 짓고,
 *    알림이 몰려도 1초에 한 번만 짓는다(`checkDelay`). 알림을 놓쳤을 때를 받쳐 60초마다 한 번 다시 견준다. 15초마다 빈 줄(`: ping`)을 보낸다.
 * ⚠ 서버리스 함수의 시간이 다해 흐름이 끊기면 브라우저의 `EventSource` 가 같은 주소로 다시 붙고, 붙자마자 한 번 견준다.
 */
const encoder = new TextEncoder();
const GAP_MS = 1000;
const FALLBACK_MS = 60_000;
const PING_MS = 15_000;

export const GET = asPerson(async (request, { params }: { params: Promise<{ kind: string; id: string }> }, kernel): Promise<Response> =>
{
    const { kind, id } = await params;

    if (channelScopeOf(kind, id) === undefined)
    {
        return Response.json({ error: "채널이 없어요." }, { status: 404 });
    }

    const channel: ChannelKind = kind === "team" ? "team" : "project";
    const cookie = request.headers.get("cookie") ?? "";
    const call: RouteCaller = (handler, path, routeParams) => handler(new Request(new URL(path, request.url), { headers: { cookie } }), { params: Promise.resolve(routeParams) });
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
                    const { digest } = await channelSnapshot(call, channel, id);
                    const signal = nextSignal(last, digest);

                    if (!closed && signal !== undefined)
                    {
                        last = signal;
                        controller.enqueue(encoder.encode(`data: ${signal}\n\n`));
                    }
                }
                catch (error)
                {
                    console.error(`[shell] 채널의 바뀐 것을 보다가 멈췄어요(${kind}:${id})`, error);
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
                }, checkDelay(lastCheckedAt, Date.now(), GAP_MS));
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
});
