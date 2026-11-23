import { randomUUID } from "node:crypto";

import {
    channelTopic,
    reportTarget,
    THREAD_RESULT_LIMIT,
    threadFits,
    threadTopic,
    transition,
    type Actor,
    type Callable,
    type ChannelScope,
    type Project,
    type ReportTarget,
    type Task,
    type TaskAction,
    type TaskActor,
} from "@os-playground/agents";

import { channelInfo, type ChannelInfo } from "./channel-context";
import { sendToChannel } from "./channel-session";
import { callIntoThread } from "./channels";
import { personOf, type KernelConfig } from "./config";
import { relayMark, turnOptions, turnPerson } from "./system-tools/relay-chain";
import { appendThreadClosed } from "./thread-notes";

/**
 * 작업이 바뀐 뒤의 일(2026-11-23, `docs/research/프로젝트-보드-계획.md` 「스레드와 작업」 · 「소통」). 판정은 끝났고 여기서는 스레드와 세션을 움직인다.
 *
 * - **담당하기**: 프로젝트의 에이전트가 할 일을 담당하면 커널이 **하모니의 이름으로** 그 작업의 스레드를 연다. 뿌리 글은 제목과 브리프이고, 담당자의 스레드 세션이
 *   브리프를 첫 말(`task.claim` 꼬리표)로 그 아래에서 실행된다. 스레드가 이미 있으면(다시 담당하기) 그 스레드를 다시 열되, 그 스레드에 담당자의 세션이 이미 있거나
 *   그 스레드의 세션이 부른 담당하기면 아무도 실행하지 않는다(사람 없이 제 세션을 끝없이 다시 실행하지 않게). 하모니와 사람이 담당하면 스레드를 열지 않는다
 *   (하모니는 채널 세션에서 이끌고, 사람은 스레드에서 일하지 않는다).
 * - **막기 · 끝내기**: 보고는 한 방향이다. 부모의 담당자(뿌리 작업이면 하모니, 도메인의 `reportTarget`)를 실행하고, 부모의 담당자가 사람이면 아무도 실행하지 않는다.
 *   작업 스레드에서 끝내면 그 스레드가 끝나고 알림은 그 턴이 끝날 때 스레드 끝 알림의 길(`channel-wake.ts`)로 간다.
 * - **풀기**: 담당자를 그 작업 스레드에서 실행한다. 풀어 준 답이 그 말이다.
 *
 * ⚠ 보고의 꼬리표는 `coordinator.send` 다. 받은 이의 답은 보고한 스레드에 서기만 하고 담당자를 실행하지 않는다(`replyThreadOf`).
 */
export interface TaskThread
{
    /** 작업 스레드의 뿌리 메시지 */
    readonly messageId: string;
    /** 그 아래에서 실행된 담당자의 세션 */
    readonly sessionId?: string;
}

export interface TaskChange
{
    readonly task: Task;
    readonly from: Task["status"];
    readonly action: TaskAction;
    readonly actor: TaskActor;
    readonly by: Actor;
    readonly project: Project;
}

const scopeOf = (task: Pick<Task, "projectId">): ChannelScope => ({ kind: "project", projectId: task.projectId });

/** 작업 스레드의 뿌리 글. 제목과 브리프다 */
export const taskRootText = (task: Pick<Task, "title" | "brief">): string => (task.brief.trim() === "" ? task.title : `${task.title}\n\n${task.brief.trim()}`);

const callableOf = (info: ChannelInfo, instanceId: string): Callable =>
    info.roster.find((member) => member.instanceId === instanceId) ?? { instanceId, name: info.names.get(instanceId) ?? "에이전트" };

/**
 * 담당한 에이전트의 작업 스레드를 열고 그 아래 담당자의 세션을 브리프로 실행한다. 스레드가 이미 있으면 다시 열고 그 스레드에서 잇는다.
 * `sessionId` 는 담당하기를 부른 세션이고, 그 턴의 선택한 것(모델 · 노력)을 담당자의 세션이 잇는다.
 */
const openTaskThread = async (task: Task, instanceId: string, config: KernelConfig, sessionId: string | undefined, now: Date): Promise<{ readonly task: Task; readonly thread: TaskThread } | undefined> =>
{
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
    // ⚠ 사람이 말한 턴에서 담당했으면 그 사람을 꼬리표에 싣는다(보안 리뷰 2026-11-23, `thread.open` 과 같다). 작업 스레드의 첫 턴이 그 사람이 있는 턴이 되어
    //   「늘 묻기」 도구를 그 사람에게 묻는다. 사람 없는 턴에서 담당했으면 싣지 않아 사람 없는 턴 그대로다
    const person = sessionId === undefined ? undefined : await turnPerson(sessionId, config);
    const replied = await callIntoThread(threadId, instanceId, {
        text: task.brief.trim() === "" ? task.title : task.brief,
        relay: { via: "task.claim", from: coordinator, sessionId: sessionId ?? "", ...(person === undefined ? {} : { onBehalfOf: person }) },
        ...(options === undefined ? {} : { options }),
    }, config);

    return { task: current, thread: { messageId: threadId, ...(replied.kind === "started" || replied.kind === "continued" ? { sessionId: replied.sessionId } : {}) } };
};

/** 보고를 받을 이에게 보낸다. 하모니면 채널 세션, 부모를 담당한 에이전트면 그 작업 스레드 세션이다. 사람이면 아무도 실행하지 않는다 */
const deliverReport = async (info: ChannelInfo, target: ReportTarget, report: { readonly text: string; readonly from: Callable; readonly sessionId?: string; readonly threadId?: string }, config: KernelConfig): Promise<string | undefined> =>
{
    const relay = relayMark("coordinator.send", report.from, { sessionId: report.sessionId ?? "", instanceId: report.from.instanceId }, report.threadId);
    const options = report.sessionId === undefined ? undefined : await turnOptions(report.sessionId, config);
    const message = { text: report.text, relay, ...(options === undefined ? {} : { options }) };

    switch (target.kind)
    {
        case "coordinator":
        {
            const sent = await sendToChannel(info, message, config);

            return sent.kind === "missing" ? undefined : sent.sessionId;
        }
        case "lead":
        {
            const sent = await callIntoThread(target.threadId, target.instanceId, message, config);

            return sent.kind === "started" || sent.kind === "continued" ? sent.sessionId : undefined;
        }
        case "person":
            return undefined;
    }
};

/** 작업의 보고(막힘 · 스레드 없이 끝냄)를 부모의 담당자에게 보낸다 */
const reportUp = async (task: Task, text: string, instanceId: string, sessionId: string | undefined, config: KernelConfig): Promise<void> =>
{
    const info = await channelInfo(scopeOf(task), config);

    if (info === undefined)
    {
        return;
    }

    const tasks = await config.store.listTasks(config.tenantId, { projectId: task.projectId });

    await deliverReport(info, reportTarget(task, tasks, info.coordinator?.instanceId), { text, from: callableOf(info, instanceId), ...(sessionId === undefined ? {} : { sessionId }), ...(task.threadId === undefined ? {} : { threadId: task.threadId }) }, config);
};

/** 끝난 스레드의 알림을 작업의 보고로 보낼 곳. 작업 스레드가 아니면 `undefined` 다(지금처럼 코디네이터에게 간다) */
export const taskNoteTarget = async (info: ChannelInfo, rootId: string, config: KernelConfig): Promise<ReportTarget | undefined> =>
{
    const tasks = await config.store.listTasks(config.tenantId, { projectId: info.scope.projectId });
    const task = tasks.find((each) => each.threadId === rootId);

    return task === undefined ? undefined : reportTarget(task, tasks, info.coordinator?.instanceId);
};

/** 끝난 작업 스레드의 알림을 부모를 담당한 에이전트의 작업 스레드에 보고로 보낸다. 보낸 세션을 돌려준다 */
export const noteToLead = async (info: ChannelInfo, target: Extract<ReportTarget, { kind: "lead" }>, note: { readonly text: string; readonly agentId?: string; readonly threadId: string }, config: KernelConfig): Promise<string | undefined> =>
    deliverReport(info, target, { text: note.text, from: callableOf(info, note.agentId ?? info.coordinator?.instanceId ?? ""), threadId: note.threadId }, config);

const kindLabel = (kind: string): string => (kind === "needs_input" ? "답이 필요해요" : "사람의 승인이 필요해요");

/** 끝낸 작업을 스레드에 적는다. 그 스레드 안의 세션이 끝냈으면 알림은 그 턴이 끝날 때 가고(`recordThreadTurn`), 밖에서 끝냈으면 지금 덧붙인다 */
const settleThread = async (task: Task, by: Actor, sessionId: string | undefined, config: KernelConfig, now: Date): Promise<void> =>
{
    const failed = task.status === "failed";

    if (task.threadId === undefined)
    {
        if (by.type === "instance")
        {
            await reportUp(task, `작업 「${task.title}」을 ${failed ? "실패로 끝냈어요" : "완료했어요"}${task.result === undefined ? "." : `: ${task.result}`}`, by.instanceId, sessionId, config);
        }

        return;
    }

    const result = failed ? `실패: ${task.result ?? "이유를 적지 않았어요"}` : (task.result ?? "");
    const closure = await config.store.closeThread(config.tenantId, { messageId: task.threadId, at: now.toISOString(), by, result: [...result].slice(0, THREAD_RESULT_LIMIT).join("") });
    const inThread = sessionId !== undefined && (await config.store.getSession(config.tenantId, sessionId))?.threadId === task.threadId;

    if (closure !== undefined && !inThread)
    {
        await appendThreadClosed([threadTopic(task.threadId), channelTopic(scopeOf(task))], now, config);
    }
};

/** 담당자를 그 작업 스레드에서 실행한다(막힘을 푼 답). 사람이 풀었으면 그 사람의 말로, 에이전트가 풀었으면 그 에이전트가 전한 말로 선다 */
const runAssignee = async (task: Task, text: string, by: Actor, sessionId: string | undefined, config: KernelConfig): Promise<void> =>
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

/** 작업이 바뀐 뒤의 일. 담당하기로 작업 스레드를 열었으면 그 스레드와 바뀐 작업을 돌려준다 */
export const afterTaskChange = async (change: TaskChange, config: KernelConfig, extra: { readonly answer?: string; readonly sessionId?: string }, now: Date): Promise<{ readonly task: Task; readonly thread: TaskThread } | undefined> =>
{
    const { task, action, actor, by } = change;

    switch (action.kind)
    {
        case "claim":
            return actor.kind === "agent" ? openTaskThread(task, actor.instanceId, config, extra.sessionId, now) : undefined;
        case "block":
            if (by.type === "instance")
            {
                await reportUp(task, `작업 「${task.title}」이 막혔어요(${kindLabel(action.block.kind)}): ${action.block.reason.trim()}`, by.instanceId, extra.sessionId, config);
            }

            return undefined;
        case "unblock":
            await runAssignee(task, extra.answer?.trim() || "막힘이 풀렸어요. 이어서 진행해 주세요.", by, extra.sessionId, config);

            return undefined;
        case "complete":
        case "fail":
            await settleThread(task, by, extra.sessionId, config, now);

            return undefined;
        case "reopen":
            if (task.threadId !== undefined)
            {
                await config.store.reopenThread(config.tenantId, task.threadId);
            }

            return undefined;
        default:
            return undefined;
    }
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

export type ThreadTaskDone =
    /** 작업 스레드가 아니다 */
    | { readonly kind: "none" }
    | { readonly kind: "done"; readonly task: Task }
    | { readonly kind: "refused"; readonly reason: string };

/**
 * 작업 스레드를 끝내면(에이전트의 `thread.done` · 사람의 「완료하기」) 그 작업의 완료로 센다. 판정은 도메인의 `transition` 이고, 스레드는 부른 쪽이 닫는다.
 * 작업 스레드가 아니면 `none` 이다.
 */
export const completeThreadTask = async (root: { readonly id: string; readonly channel: ChannelScope }, actor: TaskActor, result: string, config: KernelConfig, now: Date = new Date()): Promise<ThreadTaskDone> =>
{
    const tasks = await config.store.listTasks(config.tenantId, { projectId: root.channel.projectId });
    const task = tasks.find((each) => each.threadId === root.id);

    if (task === undefined)
    {
        return { kind: "none" };
    }

    const verdict = transition(task, { kind: "complete", result }, actor, { tasks });

    if (verdict.kind === "refused")
    {
        return verdict;
    }

    const updated = await config.store.updateTask(config.tenantId, task.id, task.revision, { ...verdict.patch, now: now.toISOString() });

    return updated.kind === "updated" ? { kind: "done", task: updated.task } : { kind: "refused", reason: "conflict" };
};
