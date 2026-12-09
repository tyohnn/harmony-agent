import type { Actor, Callable, ChannelScope, Task } from "@os-playground/agents";
import type { SpeakerRef } from "@os-playground/session";

import { channelInfo, type ChannelInfo } from "./channel-context";
import type { KernelConfig } from "./config";
import { turnOptions, turnPerson } from "./system-tools/relay-chain";
import { isWorkSession, startWorkSession, taskSessionOf } from "./work-sessions";

/**
 * 작업의 세션 열기(2026-11-23, `task-threads.ts` 에서 나눴다. 2026-12-09 부터 뿌리 메시지 없이). 프로젝트의 에이전트가 할 일을 담당하면 커널이 그 작업의
 * 세션을 연다(`startWorkSession`). 제목은 작업의 제목이고 브리프가 첫 말(`task.claim` 꼬리표)이다. 그 작업에 담당자의 세션이 이미 있으면(다시 담당하기) 끝났으면
 * 다시 열기만 하고 실행하지 않는다. 그 작업의 세션이 부른 담당하기도 실행하지 않는다(사람 없이 제 세션을 끝없이 다시 실행하지 않게).
 * 이미 있는 세션을 작업으로 올릴 때의 담당자(`raisedSessionAgent`)도 여기 있다.
 */
export interface TaskThread
{
    /** 그 작업에서 일하는 담당자의 세션 */
    readonly sessionId?: string;
}

export const scopeOf = (task: Pick<Task, "projectId">): ChannelScope => ({ kind: "project", projectId: task.projectId });

export const callableOf = (info: ChannelInfo, instanceId: string): Callable =>
    info.roster.find((member) => member.instanceId === instanceId) ?? { instanceId, name: info.names.get(instanceId) ?? "에이전트" };

/**
 * 담당한 에이전트의 그 작업 세션을 브리프로 연다. 세션이 이미 있으면 끝났으면 다시 열고 실행하지 않는다.
 * `sessionId` 는 담당하기를 부른 세션이고, 그 턴의 선택한 것(모델 · 노력)을 담당자의 세션이 잇는다. `onBehalfOf` 는 담당하기를 시킨 사람이고(작업 감시자가 싣는다),
 * 없으면 부른 세션의 그 턴의 사람이다.
 */
export const openTaskThread = async (task: Task, instanceId: string, config: KernelConfig, by: { readonly sessionId?: string; readonly onBehalfOf?: SpeakerRef }): Promise<{ readonly task: Task; readonly thread: TaskThread } | undefined> =>
{
    const sessionId = by.sessionId;
    const info = await channelInfo(scopeOf(task), config);
    const coordinator = info?.coordinator;

    if (info === undefined || coordinator === undefined)
    {
        return undefined;
    }

    // ⚠ 브리프로 실행하는 것은 그 작업에 담당자의 세션이 아직 없을 때뿐이다(보안 리뷰 2026-11-23). 다시 담당하거나 그 작업의 세션이 부르면 실행하지 않는다.
    //   그러지 않으면 작업의 턴이 놓았다 다시 담당하기로 제 세션을 사람 없이 끝없이 다시 실행한다
    const existing = await taskSessionOf(task.id, instanceId, config);

    if (existing !== undefined)
    {
        if (existing.closure !== undefined)
        {
            await config.store.reopenSession(config.tenantId, existing.id);
        }

        return { task, thread: { sessionId: existing.id } };
    }

    const caller = sessionId === undefined ? undefined : await config.store.getSession(config.tenantId, sessionId);

    if (caller?.taskId === task.id)
    {
        return { task, thread: {} };
    }

    const options = sessionId === undefined ? undefined : await turnOptions(sessionId, config);
    // ⚠ 사람이 말한 턴에서 담당했으면(감시자가 담당시켰으면 할 일을 준비되게 만든 쓰기의 사람) 그 사람을 꼬리표에 싣는다(보안 리뷰 2026-11-23, `thread.open` 과 같다).
    //   작업의 첫 턴이 그 사람이 있는 턴이 되어 「늘 묻기」 도구를 그 사람에게 묻는다. 사람 없는 턴 · 사람 없는 쓰기에서 담당했으면 싣지 않아 사람 없는 턴 그대로다
    const person = by.onBehalfOf ?? (sessionId === undefined ? undefined : await turnPerson(sessionId, config));
    const opened = await startWorkSession(task.projectId, instanceId, {
        text: task.brief.trim() === "" ? task.title : task.brief,
        relay: { via: "task.claim", from: coordinator, sessionId: sessionId ?? "", ...(person === undefined ? {} : { onBehalfOf: person }) },
        ...(options === undefined ? {} : { options }),
    }, { title: task.title, taskId: task.id }, config);

    return { task, thread: opened === undefined ? {} : { sessionId: opened.sessionId } };
};

export type RaisedThread =
    | { readonly kind: "ok"; readonly assignee: Actor }
    | { readonly kind: "refused"; readonly reason: "thread_missing" | "thread_taken" | "thread_closed" };

/**
 * 이미 있는 세션을 작업으로 올릴 때 그 세션의 담당자. 그 프로젝트의 끝나지 않은 일하는 세션이고 다른 작업을 가리키지 않아야 한다. 담당자는 그 세션의 에이전트다
 */
export const raisedSessionAgent = async (projectId: string, sessionId: string, config: KernelConfig): Promise<RaisedThread> =>
{
    const record = await config.store.getSession(config.tenantId, sessionId);

    if (record === undefined || record.projectId !== projectId || !isWorkSession(record) || record.instanceId === undefined)
    {
        return { kind: "refused", reason: "thread_missing" };
    }

    if (record.taskId !== undefined)
    {
        return { kind: "refused", reason: "thread_taken" };
    }

    return record.closure === undefined ? { kind: "ok", assignee: { type: "instance", instanceId: record.instanceId } } : { kind: "refused", reason: "thread_closed" };
};
