"use client";

import { useEffect, useState } from "react";
import { Option, Schema } from "effect";

import { TimedEvent } from "@os-playground/session";

import { paths } from "@/lib/paths";

/**
 * 세션의 이벤트를 받는다. 서버가 SSE 로 흘리는 이벤트를 시각과 함께 차례대로 모은다.
 *
 * ⚠ **이벤트를 턴 번호의 위치에 둔다.** 개발 모드의 StrictMode 는 효과를 두 번 돌려 흐름을 두 번 여는데, 두 번째 흐름이
 *    처음부터 다시 보내도 이미 받은 턴은 건너뛰어 같은 이벤트가 두 번 서지 않는다.
 * ⚠ 턴이 끝나도 닫지 않는다. 이어 말한 턴의 이벤트가 같은 흐름으로 온다.
 */
const decode = Schema.decodeUnknownOption(Schema.fromJsonString(TimedEvent));

export interface SessionEvents
{
    readonly events: ReadonlyArray<TimedEvent>;
    /** 흐름이 닫혀 다시 붙지 못한다. 세션이 없을 때(404) 그렇다 */
    readonly lost: boolean;
    /** 서버가 지난 이벤트를 다 보냈다(`event: ready`). 이벤트가 없는 세션도 이때부터 빈 대화로 선다 */
    readonly ready: boolean;
}

export const useSessionEvents = (id: string): SessionEvents =>
{
    const [events, setEvents] = useState<ReadonlyArray<TimedEvent>>([]);
    const [lost, setLost] = useState(false);
    const [ready, setReady] = useState(false);

    useEffect(() =>
    {
        const source = new EventSource(paths.eventsApi(id));

        source.onmessage = (message) =>
        {
            const timed = decode(message.data);
            const index = Number(message.lastEventId);

            if (Option.isSome(timed))
            {
                setEvents((current) => (index < current.length ? current : [...current, timed.value]));
            }
        };

        source.addEventListener("ready", () => setReady(true));

        source.onerror = () =>
        {
            if (source.readyState === EventSource.CLOSED)
            {
                setLost(true);
            }
        };

        return () => source.close();
    }, [id]);

    return { events, lost, ready };
};
