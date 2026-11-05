import { setTimeout as sleep } from "node:timers/promises";

import type { RecordingEntry } from "@os-playground/session";

import type { RunContext } from "./run";

/**
 * 녹취의 한 차례(`splitTurns`)를 다시 낸다. 실물 세션과 같은 사건을 같은 차례로 내므로 창과 테스트는 둘을 가리지 않는다.
 *
 * ⚠ **승인은 녹취의 답을 쓰지 않고 지금 사람에게 묻는다.** 녹취의 `permission.answered` 는 건너뛰고, 물음을 낸 뒤 사람의
 *    답을 기다려 그 답을 낸다. 그래서 재생으로도 승인 단추의 길을 잴 수 있다. 녹취와 다르게 답하면 그 뒤의 사건은 녹취를
 *    뜬 날의 답을 따른다. 갈래마다 다른 녹취를 떠야 하는 까닭이다.
 * ⚠ 녹취의 `channel.briefed` 도 건너뛴다. 브리핑은 차례마다 커널이 지금의 장부로 다시 짓는다.
 * ⚠ 사건 사이의 간격은 녹취의 간격을 `speed` 로 나누고 한 번에 250ms 를 넘지 않게 한다. `speed` 가 0 이면 기다리지 않는다.
 */
const MAX_GAP_MS = 250;

export const runReplay = async (context: RunContext, entries: ReadonlyArray<RecordingEntry>, speed: number): Promise<void> =>
{
    let previous = entries[0]?.at ?? 0;

    for (const entry of entries)
    {
        if (context.signal.aborted)
        {
            return;
        }

        const gap = speed === 0 ? 0 : Math.min((entry.at - previous) / speed, MAX_GAP_MS);

        previous = entry.at;

        if (gap > 0)
        {
            await sleep(gap);
        }

        const event = entry.event;

        // ⚠ 브리핑은 커널이 지금의 장부로 다시 지어 차례 앞에 냈다. 녹취의 것을 또 내면 알림이 둘 선다
        if (event.kind === "user.said" || event.kind === "permission.answered" || event.kind === "channel.briefed")
        {
            continue;
        }

        context.emit(event, entry.raw);

        if (event.kind === "permission.asked")
        {
            const decision = await context.ask(event.requestId);

            if (context.signal.aborted)
            {
                return;
            }

            context.emit({ kind: "permission.answered", requestId: event.requestId, decision });
        }
    }
};
