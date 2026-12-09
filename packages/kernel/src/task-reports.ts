import { channelTopic, reportTarget, THREAD_RESULT_LIMIT, threadTopic, type Actor, type Callable, type ReportTarget, type Task } from "@os-playground/agents";

import { channelInfo, type ChannelInfo } from "./channel-context";
import { channelSession, sendToChannel } from "./channel-session";
import { callIntoThread } from "./channels";
import type { KernelConfig } from "./config";
import { closeRootSessions } from "./root-sessions";
import { loadSession } from "./registry";
import { relayMark, turnOptions } from "./system-tools/relay-chain";
import { callableOf, scopeOf } from "./task-thread-open";
import { appendThreadClosed } from "./thread-notes";

/**
 * 작업의 보고(2026-11-23, `task-threads.ts` 에서 나눴다). 보고는 한 방향이다. 부모의 담당자(뿌리 작업이면 하모니, 도메인의 `reportTarget`)를 실행하고,
 * 부모의 담당자가 사람이면 아무도 실행하지 않는다. 작업 스레드에서 끝내면 그 스레드가 끝나고 알림은 그 턴이 끝날 때 스레드 끝 알림의 길(`channel-wake.ts`)로 간다.
 *
 * ⚠ 보고의 꼬리표는 `coordinator.send` 다. 받은 이의 답은 보고한 스레드에 서기만 하고 담당자를 실행하지 않는다(`replyThreadOf`).
 */

/** 그 알림 번호의 보고가 받는 세션에 이미 섰으면 그 세션. 빠른 길과 시계가 같은 로그 이벤트를 함께 넘겨도 한 번만 서게 한다 */
const alreadyNoted = async (info: ChannelInfo, target: ReportTarget, noteId: string, config: KernelConfig): Promise<string | undefined> =>
{
    const record = target.kind === "coordinator"
        ? await channelSession(info, config)
        : target.kind === "lead" ? (await config.store.listSessions(config.tenantId, { threadIds: [target.threadId], instanceId: target.instanceId }))[0] : undefined;
    const session = record === undefined ? undefined : await loadSession(record.id, config);
    const noted = session?.events.some(({ event }) => (event.kind === "user.said" || event.kind === "user.queued") && event.relay?.note === noteId) === true;

    return noted ? session?.id : undefined;
};

/**
 * 보고를 받을 이에게 보낸다. 하모니면 채널 세션, 부모를 담당한 에이전트면 그 작업 스레드 세션이다. 사람이면 아무도 실행하지 않는다.
 * `noteId` 를 주면(로그 이벤트에서 보낸 보고) 꼬리표에 싣고, 그 번호가 이미 선 세션에는 다시 보내지 않는다.
 */
const deliverReport = async (
    info: ChannelInfo,
    target: ReportTarget,
    report: { readonly text: string; readonly from: Callable; readonly sessionId?: string; readonly threadId?: string; readonly noteId?: string },
    config: KernelConfig,
): Promise<string | undefined> =>
{
    const noted = report.noteId === undefined ? undefined : await alreadyNoted(info, target, report.noteId, config);

    if (noted !== undefined)
    {
        return noted;
    }

    const relay = { ...relayMark("coordinator.send", report.from, { sessionId: report.sessionId ?? "", instanceId: report.from.instanceId }, report.threadId), ...(report.noteId === undefined ? {} : { note: report.noteId }) };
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

/** 작업의 보고(막힘)를 부모의 담당자에게 보낸다 */
export const reportUp = async (task: Task, text: string, instanceId: string, sessionId: string | undefined, config: KernelConfig): Promise<void> =>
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

/**
 * 끝난 작업 스레드의 알림을 부모를 담당한 에이전트의 작업 스레드에 보고로 보낸다. 보낸 세션을 돌려준다. 알림 번호(`tenant-log:<번호>`)가 이미 선 세션에는 다시 보내지 않는다
 */
export const noteToLead = async (info: ChannelInfo, target: Extract<ReportTarget, { kind: "lead" }>, note: { readonly text: string; readonly agentId?: string; readonly threadId: string; readonly noteId: string }, config: KernelConfig): Promise<string | undefined> =>
    deliverReport(info, target, { text: note.text, from: callableOf(info, note.agentId ?? info.coordinator?.instanceId ?? ""), threadId: note.threadId, noteId: note.noteId }, config);

const SETTLED: Readonly<Record<"done" | "failed", string>> = { done: "완료했어요", failed: "실패로 끝냈어요" };

/**
 * 정리된(완료 · 실패 · 취소) 자식 작업을 부모의 담당자에게 보고한다(작업 감시자, 3단계). 보낸 이는 그 작업의 담당자이고 없으면 하모니다. 받은 세션을 돌려준다.
 * 알림 번호가 이미 선 세션에는 다시 보내지 않는다.
 */
export const reportSettled = async (info: ChannelInfo, task: Task, target: Exclude<ReportTarget, { kind: "person" }>, noteId: string, config: KernelConfig): Promise<string | undefined> =>
{
    const status = task.status === "done" || task.status === "failed" || task.status === "canceled" ? task.status : undefined;

    if (status === undefined)
    {
        return undefined;
    }

    const from = task.assignee?.type === "instance" ? task.assignee.instanceId : info.coordinator?.instanceId ?? "";
    const text = status === "canceled" ? `「${task.title}」 작업이 취소됐어요.` : `「${task.title}」 작업을 ${SETTLED[status]}${task.result === undefined ? "." : `: ${task.result}`}`;

    return deliverReport(info, target, { text, from: callableOf(info, from), noteId, ...(task.threadId === undefined ? {} : { threadId: task.threadId }) }, config);
};

/**
 * 끝낸 작업을 스레드에 적는다. 그 스레드 안의 세션이 끝냈으면 알림은 그 턴이 끝날 때 가고(`recordThreadTurn`), 밖에서 끝냈으면 지금 덧붙인다.
 * 스레드가 없는 작업의 보고는 작업 감시자가 로그의 `task.done` · `task.failed` 에서 보낸다(`task-watch.ts`, 3단계).
 */
export const settleThread = async (task: Task, by: Actor, sessionId: string | undefined, config: KernelConfig, now: Date): Promise<void> =>
{
    const failed = task.status === "failed";

    if (task.threadId === undefined)
    {
        return;
    }

    const result = failed ? `실패: ${task.result ?? "이유를 적지 않았어요"}` : (task.result ?? "");
    const closure = await config.store.closeThread(config.tenantId, { messageId: task.threadId, at: now.toISOString(), by, result: [...result].slice(0, THREAD_RESULT_LIMIT).join("") });
    const inThread = sessionId !== undefined && (await config.store.getSession(config.tenantId, sessionId))?.threadId === task.threadId;

    if (closure !== undefined)
    {
        await closeRootSessions(task.threadId, closure, config);
    }

    if (closure !== undefined && !inThread)
    {
        await appendThreadClosed([threadTopic(task.threadId), channelTopic(scopeOf(task))], now, config);
    }
};
