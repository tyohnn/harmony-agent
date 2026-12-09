import { channelTopic, reportTarget, sessionTopic, THREAD_RESULT_LIMIT, type Actor, type Callable, type ReportTarget, type Task } from "@os-playground/agents";

import { channelInfo, type ChannelInfo } from "./channel-context";
import { channelSession, sendToChannel } from "./channel-session";
import type { KernelConfig } from "./config";
import { loadSession } from "./registry";
import { relayMark, turnOptions } from "./system-tools/relay-chain";
import { callableOf, scopeOf } from "./task-thread-open";
import { appendThreadClosed } from "./thread-notes";
import { callIntoSession, taskSessionOf, workSessionRefs } from "./work-sessions";

/**
 * 작업의 보고(2026-11-23, `task-threads.ts` 에서 나눴다). 보고는 한 방향이다. 부모의 담당자(뿌리 작업이면 하모니, 도메인의 `reportTarget`)를 실행하고,
 * 부모의 담당자가 사람이면 아무도 실행하지 않는다. 작업의 세션에서 끝내면 그 세션이 끝나고 알림은 그 턴이 끝날 때 스레드 끝 알림의 길(`channel-wake.ts`)로 간다.
 *
 * ⚠ 보고의 꼬리표는 `coordinator.send` 다. 받은 이의 답은 보고한 스레드에 서기만 하고 담당자를 실행하지 않는다(`replyThreadOf`).
 */

/** 그 알림 번호의 보고가 받는 세션에 이미 섰으면 그 세션. 빠른 길과 시계가 같은 로그 이벤트를 함께 넘겨도 한 번만 서게 한다 */
const alreadyNoted = async (info: ChannelInfo, target: ReportTarget, noteId: string, config: KernelConfig): Promise<string | undefined> =>
{
    const record = target.kind === "coordinator"
        ? await channelSession(info, config)
        : target.kind === "lead" ? await config.store.getSession(config.tenantId, target.sessionId) : undefined;
    const session = record === undefined ? undefined : await loadSession(record.id, config);
    const noted = session?.events.some(({ event }) => (event.kind === "user.said" || event.kind === "user.queued") && event.relay?.note === noteId) === true;

    return noted ? session?.id : undefined;
};

/**
 * 보고를 받을 이에게 보낸다. 하모니면 채널 세션, 부모를 담당한 에이전트면 그 부모 작업의 세션이다. 사람이면 아무도 실행하지 않는다.
 * `noteId` 를 주면(로그 이벤트에서 보낸 보고) 꼬리표에 싣고, 그 번호가 이미 선 세션에는 다시 보내지 않는다.
 */
const deliverReport = async (
    info: ChannelInfo,
    target: ReportTarget,
    report: { readonly text: string; readonly from: Callable; readonly sessionId?: string; readonly noteId?: string },
    config: KernelConfig,
): Promise<string | undefined> =>
{
    const noted = report.noteId === undefined ? undefined : await alreadyNoted(info, target, report.noteId, config);

    if (noted !== undefined)
    {
        return noted;
    }

    const relay = { ...relayMark("coordinator.send", report.from, { sessionId: report.sessionId ?? "", instanceId: report.from.instanceId }), ...(report.noteId === undefined ? {} : { note: report.noteId }) };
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
            return callIntoSession(target.sessionId, message, config);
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

    const [tasks, sessions] = await Promise.all([config.store.listTasks(config.tenantId, { projectId: task.projectId }), workSessionRefs(task.projectId, config)]);

    await deliverReport(info, reportTarget(task, tasks, info.coordinator?.instanceId, sessions), { text, from: callableOf(info, instanceId), ...(sessionId === undefined ? {} : { sessionId }) }, config);
};

/** 끝난 세션의 알림을 작업의 보고로 보낼 곳. 작업의 세션이 아니면 `undefined` 다(지금처럼 코디네이터에게 간다) */
export const taskNoteTarget = async (info: ChannelInfo, taskId: string | undefined, config: KernelConfig): Promise<ReportTarget | undefined> =>
{
    if (taskId === undefined)
    {
        return undefined;
    }

    const [tasks, sessions] = await Promise.all([config.store.listTasks(config.tenantId, { projectId: info.scope.projectId }), workSessionRefs(info.scope.projectId, config)]);
    const task = tasks.find((each) => each.id === taskId);

    return task === undefined ? undefined : reportTarget(task, tasks, info.coordinator?.instanceId, sessions);
};

/**
 * 끝난 작업 세션의 알림을 부모를 담당한 에이전트의 세션에 보고로 보낸다. 보낸 세션을 돌려준다. 알림 번호(`tenant-log:<번호>`)가 이미 선 세션에는 다시 보내지 않는다
 */
export const noteToLead = async (info: ChannelInfo, target: Extract<ReportTarget, { kind: "lead" }>, note: { readonly text: string; readonly agentId?: string; readonly sessionId: string; readonly noteId: string }, config: KernelConfig): Promise<string | undefined> =>
    deliverReport(info, target, { text: note.text, from: callableOf(info, note.agentId ?? info.coordinator?.instanceId ?? ""), sessionId: note.sessionId, noteId: note.noteId }, config);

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
    const session = task.assignee?.type === "instance" ? await taskSessionOf(task.id, task.assignee.instanceId, config) : undefined;

    return deliverReport(info, target, { text, from: callableOf(info, from), noteId, ...(session === undefined ? {} : { sessionId: session.id }) }, config);
};

/** 다시 연 작업의 세션을 다시 연다 */
export const reopenTaskSessions = async (task: Task, config: KernelConfig): Promise<void> =>
{
    const sessions = await config.store.listSessions(config.tenantId, { taskIds: [task.id] });

    await Promise.all(sessions.filter((session) => session.closure !== undefined).map((session) => config.store.reopenSession(config.tenantId, session.id)));
};

/**
 * 끝낸 작업의 세션을 끝낸다. 그 작업의 세션 안에서 끝냈으면 알림은 그 턴이 끝날 때 가고(`recordThreadTurn`), 밖에서 끝냈으면 지금 덧붙인다.
 * 세션이 없는 작업의 보고는 작업 감시자가 로그의 `task.done` · `task.failed` 에서 보낸다(`task-watch.ts`, 3단계).
 */
export const settleThread = async (task: Task, by: Actor, sessionId: string | undefined, config: KernelConfig, now: Date): Promise<void> =>
{
    const failed = task.status === "failed";
    const result = failed ? `실패: ${task.result ?? "이유를 적지 않았어요"}` : (task.result ?? "");
    const closure = { at: now.toISOString(), by, result: [...result].slice(0, THREAD_RESULT_LIMIT).join("") };
    const sessions = (await config.store.listSessions(config.tenantId, { taskIds: [task.id] })).filter((session) => session.closure === undefined);

    for (const session of sessions)
    {
        await config.store.closeSession(config.tenantId, session.id, closure);

        if (session.id !== sessionId)
        {
            await appendThreadClosed([sessionTopic(session.id), channelTopic(scopeOf(task))], now, config);
        }
    }
};
