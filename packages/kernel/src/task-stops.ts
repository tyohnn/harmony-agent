import { channelTopic, releasesOnStop, sessionTopic, stopOfTopics, stopTopic, threadTopic, topicId, transition, type Task, type TenantEvent, type TurnStop } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import type { KernelConfig } from "./config";
import { emitter, flushSession, loadSession } from "./registry";
import { watchAfterWrite } from "./task-watch";

/**
 * 멈춘 세션의 담당 해제(2026-11-23, `docs/research/프로젝트-보드-계획.md` 「담당」 · 「단계」 3). 담당은 끝낼 때까지 이어지지만, 그 작업의 세션이 실패하거나 사람이 멈추면
 * 커널이 담당을 놓게 해 할 일로 돌린다. 그래야 맡은 이가 멈춘 채로 진행 중에 남지 않고 감시자가 다른 에이전트에게 다시 맡긴다.
 *
 * - 턴이 끝날 때(`turns.ts` · `durable.ts`) 그 턴이 실패(`session.failed`)나 멈춤(`turn.interrupted`)으로 끝났고 그 세션이 담당한 작업 스레드의 세션이면
 *   조직의 로그에 `turn.stopped` 를 덧붙인다(`recordStoppedTurn`).
 * - 작업 감시자(`task-watch.ts`)가 그 이벤트를 받아 그 작업을 시스템의 이름으로 할 일로 돌리고(도메인의 `transition` 에서 시스템은 담당 해제만 한다),
 *   그 세션에 이유(`task.released`)를 남긴다. 작업 스레드를 여는 사람은 그 세션의 대화에서 이유를 본다(`releaseStoppedTask`).
 *
 * ⚠ 막힌 작업은 그대로 둔다(도메인의 `releasesOnStop`). 풀리면 같은 담당자가 그 작업 스레드에서 잇는다.
 * ⚠ 놓게 한 에이전트는 그 작업 스레드에 세션이 있어 감시자가 같은 할 일로 다시 고르지 않는다. 사람 없이 실패하는 턴이 같은 일을 끝없이 다시 실행하지 않는다.
 */

type Stop = { readonly kind: "failed"; readonly message: string } | { readonly kind: "interrupted" };

/** 그 턴이 어떻게 멈췄나. 그 턴의 마지막 끝(실패 · 멈춤 · 마침)으로 정하고, 실패도 멈춤도 아니면 `undefined` 다 */
const stopOf = (turn: ReadonlyArray<SessionEvent>): Stop | undefined =>
{
    const last = [...turn].reverse().find((event) => event.kind === "session.failed" || event.kind === "turn.interrupted" || event.kind === "session.finished");

    switch (last?.kind)
    {
        case "session.failed":
            return { kind: "failed", message: last.message };
        case "turn.interrupted":
            return { kind: "interrupted" };
        default:
            return undefined;
    }
};

/**
 * 작업 스레드에 남길 이유. 정해진 문장이다(리뷰 2026-11-23). 실패한 턴의 날것 오류는 다음 담당자의 브리핑(모델 입력)과 사람이 보는 알림에 싣지 않고 서버 기록에만 남긴다
 */
const reasonOf = (stop: TurnStop | undefined): string =>
{
    switch (stop)
    {
        case "failed":
            return "담당하던 세션이 오류로 멈췄어요.";
        case "interrupted":
            return "담당하던 세션을 사람이 멈췄어요.";
        default:
            return "담당하던 세션이 멈췄어요.";
    }
};

/** 그 세션이 담당한 작업 스레드의 작업. 작업 스레드의 세션이 아니거나 그 세션의 에이전트가 진행 중인 작업이 아니면 `undefined` 다 */
const stoppedTaskOf = async (sessionId: string, config: KernelConfig): Promise<{ readonly task: Task; readonly tasks: ReadonlyArray<Task>; readonly threadId: string; readonly projectId: string } | undefined> =>
{
    const record = await config.store.getSession(config.tenantId, sessionId);
    const threadId = record?.threadId;
    const root = threadId === undefined ? undefined : await config.store.getChannelMessage(config.tenantId, threadId);

    if (record?.instanceId === undefined || threadId === undefined || root?.channel.kind !== "project")
    {
        return undefined;
    }

    const tasks = await config.store.listTasks(config.tenantId, { projectId: root.channel.projectId });
    const task = tasks.find((each) => each.threadId === threadId);

    return task === undefined || !releasesOnStop(task, record.instanceId) ? undefined : { task, tasks, threadId, projectId: root.channel.projectId };
};

/**
 * 턴이 끝날 때 부른다. 그 턴(`turn` 은 그 턴의 이벤트)이 실패하거나 멈췄고 그 세션이 담당한 작업 스레드의 세션이면 로그에 `turn.stopped` 를 덧붙이고 감시자를 곧바로 부른다.
 * 덧붙인 이벤트를 돌려준다.
 */
export const recordStoppedTurn = async (sessionId: string, turn: ReadonlyArray<SessionEvent>, config: KernelConfig, now: Date = new Date()): Promise<TenantEvent | undefined> =>
{
    const stop = stopOf(turn);
    const found = stop === undefined ? undefined : await stoppedTaskOf(sessionId, config);

    if (stop === undefined || found === undefined)
    {
        return undefined;
    }

    if (stop.kind === "failed")
    {
        console.error(`[kernel] 작업 「${found.task.id}」을 담당하던 세션이 오류로 멈췄어요(${sessionId}): ${stop.message}`);
    }

    // ⚠ 감시자가 DB 에서 그 턴의 끝(실패 · 멈춤)을 다시 읽으므로, 이 세션의 이벤트가 DB 에 다 덧붙은 뒤에 덧붙인다
    await flushSession(sessionId);

    const appended = await config.store.appendTenantEvent(config.tenantId, { kind: "turn.stopped", topics: [sessionTopic(sessionId), threadTopic(found.threadId), channelTopic({ kind: "project", projectId: found.projectId }), stopTopic(stop.kind)], at: now.toISOString() });

    await watchAfterWrite(config);

    return appended;
};

/**
 * `turn.stopped` 하나를 넘긴다(작업 감시자). 그 세션의 에이전트가 진행 중인 그 작업을 시스템의 이름으로 할 일로 돌리고, 그 세션에 이유를 남긴다.
 * 그사이 다시 진행되거나(풀림 · 다시 담당하기) 이미 돌렸으면 아무것도 하지 않는다(버전이 한 번만 받는다).
 */
export const releaseStoppedTask = async (event: TenantEvent, config: KernelConfig, now: Date = new Date()): Promise<{ readonly taskId: string; readonly sessionId: string } | undefined> =>
{
    const sessionId = event.topics.map((topic) => topicId(topic, "session")).find((id) => id !== undefined);
    const found = sessionId === undefined ? undefined : await stoppedTaskOf(sessionId, config);
    const verdict = found === undefined ? undefined : transition(found.task, { kind: "release" }, { kind: "system" }, { tasks: found.tasks });

    if (sessionId === undefined || found === undefined || verdict?.kind !== "ok")
    {
        return undefined;
    }

    const updated = await config.store.updateTask(config.tenantId, found.task.id, found.task.revision, { ...verdict.patch, now: now.toISOString() });

    if (updated.kind !== "updated")
    {
        return undefined;
    }

    const session = await loadSession(sessionId, config);
    // ⚠ 멈춘 모양은 그 턴이 끝날 때 커널이 이벤트에 실은 것이다. 세션 전체의 마지막 끝을 다시 읽지 않는다(그 뒤 다른 턴이 이어졌을 수 있다)
    const reason = reasonOf(stopOfTopics(event.topics));

    // ⚠ 녹화 파일에는 적지 않는다. 턴 밖에서 커널이 덧붙인 알림이다
    if (session !== undefined)
    {
        emitter(session, false)({ kind: "task.released", taskId: found.task.id, title: found.task.title, reason });
    }

    return { taskId: found.task.id, sessionId };
};
