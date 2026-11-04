import { hasSession, isFinished, subscribe } from "@os-playground/kernel";
import { isTerminal, type TimedEvent } from "@os-playground/session";

/**
 * 세션의 사건을 SSE 로 흘린다. 줄마다 `id` 에 사건의 차례를 적어, 끊겼다 다시 붙은 브라우저가 `Last-Event-ID` 다음부터 받는다.
 *
 * ⚠ **끝난 세션에 다시 붙으면 204 로 답한다.** 서버가 흐름을 닫아도 `EventSource` 는 제 손으로 다시 붙는데, 204 를 받아야
 *    그만둔다. 창은 끝을 알리는 사건을 받으면 먼저 닫지만, 닫기 전에 다시 붙는 경우를 여기서 막는다.
 */
const encoder = new TextEncoder();

const line = (timed: TimedEvent, index: number): Uint8Array => encoder.encode(`id: ${index}\ndata: ${JSON.stringify(timed)}\n\n`);

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response>
{
    const { id } = await params;

    if (!hasSession(id))
    {
        return new Response("세션이 없어요.", { status: 404 });
    }

    const last = Number(request.headers.get("last-event-id") ?? "-1");
    const from = Number.isInteger(last) && last >= 0 ? last + 1 : 0;

    if (isFinished(id) && from > 0)
    {
        return new Response(null, { status: 204 });
    }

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
                controller.close();
            };

            stop = subscribe(id, from, (timed, index) =>
            {
                if (closed)
                {
                    return;
                }

                controller.enqueue(line(timed, index));

                if (isTerminal(timed.event))
                {
                    close();
                }
            });

            if (closed)
            {
                stop();
            }

            request.signal.addEventListener("abort", close);
        },
        cancel()
        {
            closed = true;
            stop();
        },
    });

    return new Response(stream, {
        headers: {
            "content-type": "text/event-stream; charset=utf-8",
            "cache-control": "no-cache, no-transform",
            connection: "keep-alive",
        },
    });
}
