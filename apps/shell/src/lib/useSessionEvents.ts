"use client";

import { useEffect, useState } from "react";
import { Option, Schema } from "effect";

import { isTerminal, TimedEvent, type SessionEvent } from "@os-playground/session";

import { paths } from "@/lib/paths";

/**
 * 세션의 사건을 받는다. 서버가 SSE 로 흘리는 사건을 차례대로 모은다.
 *
 * ⚠ **사건을 차례 번호의 자리에 둔다.** 개발 모드의 StrictMode 는 효과를 두 번 돌려 흐름을 두 번 여는데, 두 번째 흐름이
 *    처음부터 다시 보내도 이미 받은 차례는 건너뛰어 같은 사건이 두 번 서지 않는다.
 * ⚠ 끝을 알리는 사건을 받으면 먼저 닫는다. 닫지 않으면 `EventSource` 가 다시 붙는다.
 */
const decode = Schema.decodeUnknownOption(Schema.fromJsonString(TimedEvent));

export interface SessionEvents
{
    readonly events: ReadonlyArray<SessionEvent>;
    /** 흐름이 닫혔는데 끝을 알리는 사건을 받지 못했다. 서버가 다시 떠서 세션을 잃었을 때 그렇다 */
    readonly lost: boolean;
}

export const useSessionEvents = (id: string): SessionEvents =>
{
    const [events, setEvents] = useState<ReadonlyArray<SessionEvent>>([]);
    const [lost, setLost] = useState(false);

    useEffect(() =>
    {
        let ended = false;
        const source = new EventSource(paths.eventsApi(id));

        source.onmessage = (message) =>
        {
            const timed = decode(message.data);
            const index = Number(message.lastEventId);

            if (Option.isNone(timed))
            {
                return;
            }

            setEvents((current) => (index < current.length ? current : [...current, timed.value.event]));

            if (isTerminal(timed.value.event))
            {
                ended = true;
                source.close();
            }
        };

        source.onerror = () =>
        {
            if (source.readyState === EventSource.CLOSED && !ended)
            {
                setLost(true);
            }
        };

        return () => source.close();
    }, [id]);

    return { events, lost };
};
