import type { Actor, Task } from "@os-playground/agents";

import { channelInfo } from "./channel-context";
import { callIntoThread } from "./channels";
import { personOf, type KernelConfig } from "./config";
import { relayMark } from "./system-tools/relay-chain";
import { callableOf, scopeOf } from "./task-thread-open";

/**
 * 막힘 풀기(2026-11-23, `task-threads.ts` 에서 나눴다). 담당자를 그 작업 스레드에서 실행한다. 풀어 준 답이 그 말이다.
 */
/** 담당자를 그 작업 스레드에서 실행한다(막힘을 푼 답). 사람이 풀었으면 그 사람의 말로, 에이전트가 풀었으면 그 에이전트가 전한 말로 선다 */
export const runAssignee = async (task: Task, text: string, by: Actor, sessionId: string | undefined, config: KernelConfig): Promise<void> =>
{
    const assignee = task.assignee;
    const info = await channelInfo(scopeOf(task), config);
    const person = personOf(config);

    if (assignee?.type !== "instance" || task.threadId === undefined || info === undefined)
    {
        return;
    }

    const message = by.type === "user"
        ? { text, ...(person === undefined ? {} : { by: { userId: person.userId, name: person.name } }) }
        : { text, relay: relayMark("thread.send", callableOf(info, by.instanceId), { sessionId: sessionId ?? "", instanceId: by.instanceId }) };

    await callIntoThread(task.threadId, assignee.instanceId, message, config);
};
