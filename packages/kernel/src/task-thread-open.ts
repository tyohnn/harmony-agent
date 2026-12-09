import { randomUUID } from "node:crypto";

import { threadFits, type Actor, type Callable, type ChannelScope, type Task } from "@os-playground/agents";
import type { SpeakerRef } from "@os-playground/session";

import { channelInfo, type ChannelInfo } from "./channel-context";
import { callIntoThread } from "./channels";
import type { KernelConfig } from "./config";
import { reopenRootSessions } from "./root-sessions";
import { turnOptions, turnPerson } from "./system-tools/relay-chain";

/**
 * 작업 스레드 열기(2026-11-23, `task-threads.ts` 에서 나눴다). 프로젝트의 에이전트가 할 일을 담당하면 커널이 **하모니의 이름으로** 그 작업의 스레드를 연다.
 * 뿌리 글은 제목과 브리프이고, 담당자의 스레드 세션이 브리프를 첫 말(`task.claim` 꼬리표)로 그 아래에서 실행된다. 스레드가 이미 있으면(다시 담당하기) 그 스레드를 다시 열되,
 * 그 스레드에 담당자의 세션이 이미 있거나 그 스레드의 세션이 부른 담당하기면 아무도 실행하지 않는다(사람 없이 제 세션을 끝없이 다시 실행하지 않게).
 * 이미 있는 스레드를 작업으로 올릴 때의 담당자(`raisedThreadAgent`)도 여기 있다.
 */
export interface TaskThread
{
    /** 작업 스레드의 뿌리 메시지 */
    readonly messageId: string;
    /** 그 아래에서 실행된 담당자의 세션 */
    readonly sessionId?: string;
}

export const scopeOf = (task: Pick<Task, "projectId">): ChannelScope => ({ kind: "project", projectId: task.projectId });

/** 작업 스레드의 뿌리 글. 제목과 브리프다 */
export const taskRootText = (task: Pick<Task, "title" | "brief">): string => (task.brief.trim() === "" ? task.title : `${task.title}\n\n${task.brief.trim()}`);

export const callableOf = (info: ChannelInfo, instanceId: string): Callable =>
    info.roster.find((member) => member.instanceId === instanceId) ?? { instanceId, name: info.names.get(instanceId) ?? "에이전트" };

/**
 * 담당한 에이전트의 작업 스레드를 열고 그 아래 담당자의 세션을 브리프로 실행한다. 스레드가 이미 있으면 다시 열고 그 스레드에서 잇는다.
 * `sessionId` 는 담당하기를 부른 세션이고, 그 턴의 선택한 것(모델 · 노력)을 담당자의 세션이 잇는다. `onBehalfOf` 는 담당하기를 시킨 사람이고(작업 감시자가 싣는다),
 * 없으면 부른 세션의 그 턴의 사람이다.
 */
export const openTaskThread = async (task: Task, instanceId: string, config: KernelConfig, by: { readonly sessionId?: string; readonly onBehalfOf?: SpeakerRef }, now: Date): Promise<{ readonly task: Task; readonly thread: TaskThread } | undefined> =>
{
    const sessionId = by.sessionId;

    const info = await channelInfo(scopeOf(task), config);
    const coordinator = info?.coordinator;

    if (info === undefined || coordinator === undefined)
    {
        return undefined;
    }

    let current = task;
    // ⚠ 작업이 가리키는 스레드가 그 프로젝트의 채널 메시지가 아니면(옮긴 계획 줄 · 지운 메시지) 다시 쓰지 않고 새로 연다(보안 리뷰 2026-11-23)
    const kept = task.threadId === undefined ? undefined : await config.store.getChannelMessage(config.tenantId, task.threadId);
    let threadId = kept !== undefined && threadFits(task.projectId, kept) ? kept.id : undefined;

    if (threadId === undefined)
    {
        const root = await config.store.addChannelMessage(config.tenantId, { id: randomUUID(), channel: info.scope, author: { type: "instance", instanceId: coordinator.instanceId }, text: taskRootText(task), at: now.toISOString() });

        if (root === undefined)
        {
            return undefined;
        }

        const set = await config.store.updateTask(config.tenantId, task.id, task.revision, { threadId: root.id, now: now.toISOString() });

        current = set.kind === "updated" ? set.task : task;
        threadId = root.id;
    }
    else
    {
        await config.store.reopenThread(config.tenantId, threadId);
        await reopenRootSessions(threadId, config);
    }

    // ⚠ 브리프로 실행하는 것은 그 작업 스레드에 담당자의 세션이 아직 없을 때뿐이다(보안 리뷰 2026-11-23). 다시 담당하거나 그 스레드의 세션이 부르면 실행하지 않는다.
    //   그러지 않으면 작업 스레드의 턴이 놓았다 다시 담당하기로 제 세션을 사람 없이 끝없이 다시 실행한다
    const existing = (await config.store.listSessions(config.tenantId, { threadIds: [threadId], instanceId }))[0];
    const caller = sessionId === undefined ? undefined : await config.store.getSession(config.tenantId, sessionId);

    if (existing !== undefined || caller?.threadId === threadId)
    {
        return { task: current, thread: { messageId: threadId, ...(existing === undefined ? {} : { sessionId: existing.id }) } };
    }

    const options = sessionId === undefined ? undefined : await turnOptions(sessionId, config);
    // ⚠ 사람이 말한 턴에서 담당했으면(감시자가 담당시켰으면 할 일을 준비되게 만든 쓰기의 사람) 그 사람을 꼬리표에 싣는다(보안 리뷰 2026-11-23, `thread.open` 과 같다).
    //   작업 스레드의 첫 턴이 그 사람이 있는 턴이 되어 「늘 묻기」 도구를 그 사람에게 묻는다. 사람 없는 턴 · 사람 없는 쓰기에서 담당했으면 싣지 않아 사람 없는 턴 그대로다
    const person = by.onBehalfOf ?? (sessionId === undefined ? undefined : await turnPerson(sessionId, config));
    const replied = await callIntoThread(threadId, instanceId, {
        text: task.brief.trim() === "" ? task.title : task.brief,
        relay: { via: "task.claim", from: coordinator, sessionId: sessionId ?? "", ...(person === undefined ? {} : { onBehalfOf: person }) },
        ...(options === undefined ? {} : { options }),
    }, config);

    return { task: current, thread: { messageId: threadId, ...(replied.kind === "started" || replied.kind === "continued" ? { sessionId: replied.sessionId } : {}) } };
};

export type RaisedThread =
    | { readonly kind: "ok"; readonly assignee: Actor }
    | { readonly kind: "refused"; readonly reason: "thread_missing" | "thread_taken" | "thread_closed" };

/**
 * 이미 있는 스레드를 작업으로 올릴 때 그 스레드의 담당자. 그 프로젝트의 끝나지 않은 스레드이고 다른 작업이 가리키지 않아야 한다. 담당자는 그 스레드에서 마지막으로 연
 * 에이전트 세션의 에이전트이고, 에이전트 세션이 없으면(코디네이터가 채널 세션에서만 답했다) 코디네이터다.
 */
export const raisedThreadAgent = async (projectId: string, threadId: string, tasks: ReadonlyArray<Task>, config: KernelConfig): Promise<RaisedThread> =>
{
    const root = await config.store.getChannelMessage(config.tenantId, threadId);
    const info = root === undefined ? undefined : await channelInfo(root.channel, config);

    if (root === undefined || info === undefined || !threadFits(projectId, root))
    {
        return { kind: "refused", reason: "thread_missing" };
    }

    if (tasks.some((task) => task.threadId === threadId))
    {
        return { kind: "refused", reason: "thread_taken" };
    }

    if ((await config.store.listThreadClosures(config.tenantId, [threadId])).length > 0)
    {
        return { kind: "refused", reason: "thread_closed" };
    }

    const sessions = [...await config.store.listSessions(config.tenantId, { threadIds: [threadId] })].sort((left, right) => left.createdAt.localeCompare(right.createdAt));
    const agent = sessions.flatMap((session) => (session.instanceId === undefined ? [] : [session.instanceId])).at(-1) ?? info.coordinator?.instanceId;

    return agent === undefined ? { kind: "refused", reason: "thread_missing" } : { kind: "ok", assignee: { type: "instance", instanceId: agent } };
};
