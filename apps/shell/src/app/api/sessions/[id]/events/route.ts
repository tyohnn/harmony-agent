import { hasSession, subscribe } from "@os-playground/kernel";
import type { TimedEvent } from "@os-playground/session";

import { asPerson } from "../../../_lib/kernel";

/**
 * 세션의 이벤트를 SSE 로 흘린다. 줄마다 `id` 에 이벤트의 턴을 적어, 끊겼다 다시 붙은 브라우저가 `Last-Event-ID` 다음부터 받는다.
 *
 * ⚠ **턴이 끝나도 흐름을 닫지 않는다.** 사람이 이어 말하면 그 턴의 이벤트가 같은 흐름으로 온다. 흐름은 브라우저가 떠날 때 닫힌다.
 * ⚠ 15초마다 빈 줄(`: ping`)을 보낸다. 오래 조용한 흐름을 중간의 프록시가 끊지 않게 한다.
 * ⚠ 지난 이벤트를 다 보낸 뒤 `event: ready` 한 줄을 보낸다. 이벤트가 하나도 없는 세션(첫 턴을 열다가 멈춘 세션)도 화면이 기다리는 얼굴을 없앤다.
 */
const encoder = new TextEncoder();
const PING_MS = 15_000;

const line = (timed: TimedEvent, index: number): Uint8Array => encoder.encode(`id: ${index}\ndata: ${JSON.stringify(timed)}\n\n`);
const READY = encoder.encode("event: ready\ndata: \n\n");

export const GET = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const { id } = await params;

    if (!(await hasSession(id, kernel)))
    {
        return new Response("세션이 없어요.", { status: 404 });
    }

    const last = Number(request.headers.get("last-event-id") ?? "-1");
    const from = Number.isInteger(last) && last >= 0 ? last + 1 : 0;
    let stop = (): void => undefined;
    let ping: ReturnType<typeof setInterval> | undefined;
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
                clearInterval(ping);
                controller.close();
            };

            // ⚠ 세션은 위에서 확인했으므로 구독은 항상 선다. 구독이 서기 전에 끊기면 선 뒤에 바로 끊는다
            void subscribe(id, from, (timed, index) =>
            {
                if (!closed)
                {
                    controller.enqueue(line(timed, index));
                }
            }, kernel).then((unsubscribe) =>
            {
                stop = unsubscribe ?? (() => undefined);

                if (closed)
                {
                    stop();

                    return;
                }

                // ⚠ 구독은 지난 이벤트를 다 넘긴 뒤에 선다. 그래서 이 줄은 지난 이벤트 뒤에 간다
                controller.enqueue(READY);
            });
            ping = setInterval(() => controller.enqueue(encoder.encode(": ping\n\n")), PING_MS);
            request.signal.addEventListener("abort", close);
        },
        cancel()
        {
            closed = true;
            stop();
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
