import type { Actor, Task } from "@os-playground/agents";

import { channelInfo } from "./channel-context";
import { personOf, type KernelConfig } from "./config";
import { relayMark } from "./system-tools/relay-chain";
import { callableOf, scopeOf } from "./task-thread-open";
import { callIntoSession, startWorkSession, taskSessionOf } from "./work-sessions";

/**
 * 막힘 풀기(2026-11-23, `task-threads.ts` 에서 나눴다). 담당자를 그 작업의 세션에서 실행하고(끝났으면 다시 열고, 없으면 연다), 풀어 준 답이 그 말이다.
 * 사람이 풀었으면 그 사람의 말로, 에이전트가 풀었으면 그 에이전트가 전한 말로 선다.
 */
export const runAssignee = async (task: Task, text: string, by: Actor, sessionId: string | undefined, config: KernelConfig): Promise<void> =>
{
    const assignee = task.assignee;
    const info = await channelInfo(scopeOf(task), config);
    const person = personOf(config);

    if (assignee?.type !== "instance" || info === undefined)
    {
        return;
    }

    const message = by.type === "user"
        ? { text, ...(person === undefined ? {} : { by: { userId: person.userId, name: person.name } }) }
        : { text, relay: relayMark("thread.send", callableOf(info, by.instanceId), { sessionId: sessionId ?? "", instanceId: by.instanceId }) };

    const existing = await taskSessionOf(task.id, assignee.instanceId, config);

    if (existing === undefined)
    {
        await startWorkSession(task.projectId, assignee.instanceId, message, { title: task.title, taskId: task.id }, config);

        return;
    }

    if (existing.closure !== undefined)
    {
        await config.store.reopenSession(config.tenantId, existing.id);
    }

    await callIntoSession(existing.id, message, config);
};
