import { setTimeout as sleep } from "node:timers/promises";

import type { RecordingEntry, SessionEvent } from "@os-playground/session";

import type { RunContext } from "./run";

/**
 * 녹화의 한 턴(`splitTurns`)을 다시 낸다. 실물 세션과 같은 이벤트를 같은 차례로 내므로 창과 테스트는 둘을 가리지 않는다.
 *
 * ⚠ **승인은 녹화의 답을 쓰지 않고 지금 사람에게 묻는다.** 녹화의 `permission.answered` 는 건너뛰고, 질문을 낸 뒤 사람의
 *    답을 기다려 그 답을 낸다. 그래서 재생으로도 승인 단추의 길을 잴 수 있다. 녹화와 다르게 답하면 그 뒤의 이벤트는 녹화를
 *    뜬 날의 답을 따른다. 갈래마다 다른 녹화를 떠야 하는 이유이다.
 * ⚠ 녹화의 `channel.briefed` · `channel.noted` 도 건너뛴다. 브리핑과 스레드 끝 알림은 커널이 지금의 DB 로 다시 낸다.
 * ⚠ **도구는 실행하지 않는 것이 기본이다.** 녹화의 결과를 그대로 낸다. `onToolCalled` 를 주면 녹화의 `tool.returned` 를 내기 직전에
 *    그 호출(`tool.called`)로 기다려 호출한다. 지금 사람이 거부한 호출과 녹화에서 실패한 호출은 호출하지 않는다. 실물에서 처리기가 승인
 *    뒤 · 결과 앞에 실행되는 자리와 같다. 재생에서도 처리기를 다시 호출하는 시스템 도구(`replays`)가 이 자리를 쓴다(`system-tools/turn.ts`).
 * ⚠ 이벤트 사이의 간격은 녹화의 간격을 `speed` 로 나누고 한 번에 250ms 를 넘지 않게 한다. `speed` 가 0 이면 기다리지 않는다.
 */
const MAX_GAP_MS = 250;

export type ToolCalled = Extract<SessionEvent, { kind: "tool.called" }>;

export const runReplay = async (context: RunContext, entries: ReadonlyArray<RecordingEntry>, speed: number, onToolCalled?: (event: ToolCalled) => Promise<void>): Promise<void> =>
{
    let previous = entries[0]?.at ?? 0;
    const called = new Map<string, ToolCalled>();
    const denied = new Set<string>();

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

        // ⚠ 브리핑은 커널이 지금의 DB 로 다시 지어 턴 앞에 냈다. 녹화의 것을 또 내면 알림이 둘 선다. 스레드 끝 알림 · 턴의 메모리도 지금의 DB 가 낸다
        if (event.kind === "user.said" || event.kind === "permission.answered" || event.kind === "question.answered" || event.kind === "channel.briefed" || event.kind === "channel.noted" || event.kind === "memory.loaded")
        {
            continue;
        }

        if (event.kind === "tool.called")
        {
            called.set(event.toolUseId, event);
        }

        const call = event.kind === "tool.returned" && !event.isError && !denied.has(event.toolUseId) ? called.get(event.toolUseId) : undefined;

        if (call !== undefined && onToolCalled !== undefined)
        {
            await onToolCalled(call);
        }

        context.emit(event, entry.raw);

        if (event.kind === "permission.asked")
        {
            const decision = await context.ask(event.requestId);

            if (context.signal.aborted)
            {
                return;
            }

            if (decision === "deny")
            {
                denied.add(event.toolUseId);
            }

            context.emit({ kind: "permission.answered", requestId: event.requestId, decision });
        }

        if (event.kind === "question.asked")
        {
            const answers = await context.askQuestion(event.requestId);

            if (context.signal.aborted)
            {
                return;
            }

            const skipped = answers === undefined || Object.keys(answers).length === 0;

            context.emit({ kind: "question.answered", requestId: event.requestId, answers: answers ?? {}, ...(skipped ? { skipped: true } : {}) });
        }
    }
};
