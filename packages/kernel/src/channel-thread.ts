import type { CoordinatorThread } from "@os-playground/agents";

import type { ChannelInfo, CoordinatorThreads } from "./channel-context";
import type { ThreadReply } from "./channels";

/**
 * 스레드에 서는 코디네이터의 줄(10c-5). 코디네이터는 남의 스레드에 세션을 갖지 않고 채널 세션 하나에서 답하므로, 그 채널 세션이 그 스레드에서 받은 말과
 * 답을 스레드의 답하는 이 하나로 세운다. 세션 번호는 채널 세션이라 「세션 열기」는 채널 세션으로 간다.
 * 코디네이터가 `thread.open` 으로 연 자기 스레드(2026-11-11)는 그 스레드 세션이 답하므로, 구성원 에이전트의 스레드처럼 그 세션의 대화로 선다.
 *
 * ⚠ 상태는 그 스레드의 말로 실행되는지로 센다. 채널 세션이 다른 스레드의 말로 실행되고 있어도 이 스레드의 말이 대기열에 서 있으면 기다리는 중이다.
 */
const STATUS: Readonly<Record<CoordinatorThread["status"], ThreadReply["status"]>> = { queued: "starting", running: "running", finished: "finished", failed: "failed" };

/** 그 스레드의 코디네이터 줄. 코디네이터가 그 스레드의 말을 받은 적이 없으면 빈 목록이다 */
export const coordinatorReplies = (info: ChannelInfo, coordinator: CoordinatorThreads, messageId: string): ReadonlyArray<ThreadReply> =>
{
    const thread = coordinator.threads.get(messageId);

    if (thread === undefined || coordinator.sessionId === undefined || info.coordinator === undefined)
    {
        return [];
    }

    const answers = thread.lines.filter((line) => line.role === "coordinator");

    return [{
        sessionId: coordinator.sessionId,
        instanceId: info.coordinator.instanceId,
        name: info.coordinator.name,
        status: STATUS[thread.status],
        summary: answers.at(-1)?.text.split("\n")[0] ?? "",
        said: thread.lines.filter((line) => line.role !== "coordinator").length,
        startedAt: thread.since,
        updatedAt: thread.lines.at(-1)?.at ?? thread.since,
        lines: thread.lines,
    }];
};
