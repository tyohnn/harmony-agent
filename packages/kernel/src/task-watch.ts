import {
    activeCount,
    actorOfTopics,
    channelAgents,
    coordinatorOf,
    isFinished,
    onBehalfOfTopics,
    readiness,
    readyRuns,
    settledReport,
    TASK_WATCH_CONSUMER,
    topicId,
    type Project,
    type Task,
    type TenantEvent,
    type TenantEventKind,
    type WatchPool,
} from "@os-playground/agents";

import type { SessionEvent, SpeakerRef } from "@os-playground/session";

import { channelInfo } from "./channel-context";
import { systemKernel, type KernelConfig } from "./config";
import { reportSettled } from "./task-reports";
import { applyTaskAction } from "./task-act";
import { recordStoppedTurn, settleStoppedTask } from "./task-stops";
import { noteIdOf } from "./thread-notes";
import { workSessionRefs } from "./work-sessions";

/**
 * 작업 감시자(2026-11-23, `docs/research/프로젝트-보드-계획.md` 「단계」 3 · 「조직 로그와의 연결」). 스레드 끝 알림의 소비자(`thread-notes.ts`)처럼 조직의 로그를
 * 저장된 커서(`task-watch`)로 따라가며, 작업 이벤트마다 아래 일을 한다. 누구를 고르는지는 도메인(`task-watch.ts` 의 `readyRuns` · `settledReport` · `stopVerdict`)이 정한다.
 *
 * - **준비된 할 일 맡기기**: 작업 이벤트가 오면 그 프로젝트의 준비된 할 일을 다시 읽어 담당 후보나 쉬고 있는 에이전트로 담당하게 한다. 담당하기는 그 에이전트의
 *   이름으로 커널이 하고(`actOnTask`), 하모니의 이름으로 작업 스레드가 열려 그 에이전트의 세션이 브리프로 실행된다. 앞선 작업이 완료되어 기다림이 풀린 것은 로그에
 *   `task.ready` 로 남지 않으므로 `task.done` 에서도 다시 읽는다. 「무엇이 바뀌었나」가 아니라 「지금 무엇이 준비됐나」를 보므로 놓친 이벤트도 다음 이벤트가 잡는다.
 * - **정리된 자식 보고하기**: `task.done` · `task.failed` · `task.canceled` 면 부모의 담당자를 보고(`coordinator.send` 꼬리표)로 실행한다. 작업 스레드가 닫히며
 *   끝난 것은 스레드 끝 알림이 마지막 답과 함께 보고하므로 여기서 보내지 않는다(한 번의 정리에 보고는 하나다).
 * - **멈춘 세션의 작업**: `turn.stopped`(담당자가 그 작업을 하던 턴이 실패하거나 사람이 멈췄다)면 오류는 할 일로 돌리고, 사람의 멈추기는 담당자를 둔 채
 *   사람을 기다리는 막힘으로 두며, 그 세션에 이유를 남긴다(`task-stops.ts`).
 *
 * ⚠ **같은 이벤트를 두 번 넘겨도 한 번만 실행된다.** 담당하기와 해제는 작업의 버전(`revision`)이 한 번만 받고, 보고는 로그 번호에서 지은 알림 번호
 *    (`tenant-log:<번호>`)를 실어 그 번호가 이미 선 세션에는 다시 보내지 않는다.
 * ⚠ 빠른 길: 작업을 바꾸는 커널의 길(`createProjectTask` · `actOnTask` · `completeThreadTask`)과 멈춘 턴의 끝(`recordStoppedTurn`)이 바로 이 함수를 부른다.
 *    받침: 시계(`/api/cron/tick` · 로컬 30초 시계)가 저장된 커서 뒤부터 이어 넘긴다. 같은 조직은 이 프로세스 안에서 한 줄로 선다.
 * ⚠ 사람 없이 실행되는 길이라 시스템(`channel`)의 설정으로 실행한다. 감시자가 맡긴 작업 스레드의 첫 턴은, 그 할 일을 준비되게 만든 쓰기를 사람이 시켰으면
 *    (사람 행위자 · 사람이 말한 턴, 로그의 `for:` 토픽) 그 사람이 있는 턴이고 그 밖에는 사람 없는 턴이다(보안 리뷰 2026-11-23). 「늘 묻기」 도구를 그 사람에게 묻는다.
 */
const PAGE = 100;

/** 감시자가 읽는 종류 */
const WATCHED: ReadonlySet<TenantEventKind> = new Set<TenantEventKind>([
    "task.created",
    "task.ready",
    "task.started",
    "task.blocked",
    "task.unblocked",
    "task.done",
    "task.failed",
    "task.canceled",
    "task.released",
    "turn.stopped",
]);

export type WatchStep =
    /** 그 에이전트가 할 일을 담당했다. `sessionId` 는 작업 스레드에서 브리프로 실행된 세션이다 */
    | { readonly kind: "assigned"; readonly seq: number; readonly taskId: string; readonly instanceId: string; readonly sessionId?: string }
    /** 정리된 자식을 부모의 담당자에게 보고했다 */
    | { readonly kind: "reported"; readonly seq: number; readonly taskId: string; readonly sessionId: string }
    /** 멈춘 세션의 작업을 할 일로 돌렸거나(오류) 사람을 기다리는 막힘으로 두었다(사람의 멈추기). `sessionId` 는 이유를 남긴 그 세션이다 */
    | { readonly kind: "released" | "blocked"; readonly seq: number; readonly taskId: string; readonly sessionId: string };

const holder = globalThis as typeof globalThis & { osPlaygroundTaskWatch?: Map<string, Promise<unknown>> };

/** 같은 조직의 감시를 이 프로세스 안에서 한 줄로 세운다 */
const inLine = async <T>(tenantId: string, work: () => Promise<T>): Promise<T> =>
{
    holder.osPlaygroundTaskWatch ??= new Map();

    const lines = holder.osPlaygroundTaskWatch;
    const current = (lines.get(tenantId) ?? Promise.resolve()).catch(() => undefined).then(work);
    const settled = current.catch(() => undefined);

    lines.set(tenantId, settled);
    void settled.then(() =>
    {
        if (lines.get(tenantId) === settled)
        {
            lines.delete(tenantId);
        }
    });

    return current;
};

/** 감시자가 고를 수 있는 그 프로젝트의 에이전트와 처지. 일시 중지 · 보관한 에이전트는 빼고, 진행 수는 프로젝트를 넘어 센다 */
const poolOf = async (project: Project, tasks: ReadonlyArray<Task>, config: KernelConfig): Promise<WatchPool> =>
{
    const coordinator = coordinatorOf(project);
    const members = channelAgents(project).filter((id) => id !== coordinator);
    const instances = await Promise.all(members.map(async (id) => config.store.getAgentInstance(config.tenantId, id)));
    const agents = members.filter((_id, index) => instances[index]?.status === "active");
    const active = await Promise.all(agents.map(async (id) => [id, activeCount(await config.store.listTasks(config.tenantId, { assignee: { type: "instance", instanceId: id } }), id)] as const));
    const ready = tasks.filter((task) => readiness(task, tasks).kind === "ready");
    const sessions = ready.length === 0 ? [] : await config.store.listSessions(config.tenantId, { taskIds: ready.map((task) => task.id) });
    const tried = ready.map((task) =>
        [task.id, new Set(sessions.filter((session) => session.taskId === task.id).flatMap((session) => (session.instanceId === undefined ? [] : [session.instanceId])))] as const);

    return { ...(coordinator === undefined ? {} : { coordinator }), agents, active: new Map(active), tried: new Map(tried) };
};

/** 그 프로젝트의 준비된 할 일을 맡긴다 */
/**
 * 그 이벤트의 쓰기를 시킨 사람(로그의 `for:` 토픽)을 그 사람이 있는 턴의 꼬리표로 옮긴다. 이름은 조직의 사람에서 읽는다. 사람 없는 쓰기면 없다
 */
const writerOf = async (event: TenantEvent, config: KernelConfig): Promise<SpeakerRef | undefined> =>
{
    const userId = onBehalfOfTopics(event.topics);
    const member = userId === undefined ? undefined : (await config.store.listMembers(config.tenantId)).find((each) => each.userId === userId);

    return member === undefined ? undefined : { userId: member.userId, name: member.name ?? "" };
};

/**
 * 그 프로젝트의 준비된 할 일을 맡긴다. 그 이벤트가 준비되게 만든 할 일(그 작업이나 그 작업을 기다리던 작업)은 그 쓰기를 시킨 사람이 있는 턴으로 맡기고(보안 리뷰 2026-11-23),
 * 다른 할 일과 사람 없는 쓰기로 준비된 할 일은 사람 없는 턴으로 맡긴다
 */
const assignReady = async (event: TenantEvent, source: Task, config: KernelConfig): Promise<ReadonlyArray<WatchStep>> =>
{
    const seq = event.seq;
    const projectId = source.projectId;
    const project = await config.store.getProject(config.tenantId, projectId);
    const tasks = await config.store.listTasks(config.tenantId, { projectId });

    if (project === undefined || !tasks.some((task) => readiness(task, tasks).kind === "ready"))
    {
        return [];
    }

    const steps: Array<WatchStep> = [];
    const writer = await writerOf(event, config);
    const madeReady = (taskId: string): boolean => taskId === source.id || tasks.some((each) => each.id === taskId && each.needs.includes(source.id));

    for (const run of readyRuns(tasks, await poolOf(project, tasks, config)))
    {
        const onBehalfOf = writer !== undefined && madeReady(run.taskId) ? writer : undefined;
        // ⚠ 감시자 안에서는 감시자를 다시 부르지 않는 몸통(`applyTaskAction`)으로 담당한다. 같은 줄에서 저 자신을 기다리게 된다
        const outcome = await applyTaskAction(run.taskId, { kind: "claim" }, { type: "instance", instanceId: run.instanceId }, config, onBehalfOf === undefined ? {} : { onBehalfOf });

        if (outcome.kind === "ok")
        {
            steps.push({ kind: "assigned", seq, taskId: run.taskId, instanceId: run.instanceId, ...(outcome.thread?.sessionId === undefined ? {} : { sessionId: outcome.thread.sessionId }) });
        }
    }

    return steps;
};

/** 정리된 자식을 부모의 담당자에게 보고한다 */
const reportStep = async (event: TenantEvent, task: Task, config: KernelConfig): Promise<ReadonlyArray<WatchStep>> =>
{
    const info = await channelInfo({ kind: "project", projectId: task.projectId }, config);
    const tasks = await config.store.listTasks(config.tenantId, { projectId: task.projectId });
    const verdict = info === undefined ? undefined : settledReport(task, tasks, info.coordinator?.instanceId, actorOfTopics(event.topics), await workSessionRefs(task.projectId, config));

    if (info === undefined || verdict?.kind !== "report")
    {
        return [];
    }

    const sessionId = await reportSettled(info, task, verdict.target, noteIdOf(event.seq), config);

    return sessionId === undefined ? [] : [{ kind: "reported", seq: event.seq, taskId: task.id, sessionId }];
};

/** 이벤트 하나를 넘긴다 */
const handle = async (event: TenantEvent, config: KernelConfig): Promise<ReadonlyArray<WatchStep>> =>
{
    if (event.kind === "turn.stopped")
    {
        const settled = await settleStoppedTask(event, config);

        return settled === undefined ? [] : [{ kind: settled.outcome, seq: event.seq, taskId: settled.taskId, sessionId: settled.sessionId }];
    }

    const taskId = event.topics.map((topic) => topicId(topic, "task")).find((id) => id !== undefined);
    const task = taskId === undefined ? undefined : await config.store.getTask(config.tenantId, taskId);

    if (task === undefined)
    {
        return [];
    }

    const reported = isFinished(task.status) && (event.kind === "task.done" || event.kind === "task.failed" || event.kind === "task.canceled") ? await reportStep(event, task, config) : [];

    return [...reported, ...await assignReady(event, task, config)];
};

/** 그 조직의 저장된 커서 뒤에 쌓인 작업 이벤트를 넘긴다. 이번에 한 일을 돌려준다 */
export const watchTasks = async (caller: KernelConfig): Promise<ReadonlyArray<WatchStep>> => inLine(caller.tenantId, async () =>
{
    const config = systemKernel(caller.tenantId, "channel", caller);
    const steps: Array<WatchStep> = [];

    for (;;)
    {
        const cursor = await config.store.readLogCursor(TASK_WATCH_CONSUMER, config.tenantId);
        const read = await config.store.readTenantEvents(config.tenantId, cursor, PAGE);

        if (read.reset)
        {
            console.error(`[kernel] 작업 감시자의 커서(${cursor})가 보관 기한보다 앞서 있어 머리(${read.head})로 옮겨요`);
            await config.store.advanceLogCursor(TASK_WATCH_CONSUMER, config.tenantId, cursor, read.head);

            return steps;
        }

        for (const event of read.events.filter((each) => WATCHED.has(each.kind)))
        {
            try
            {
                steps.push(...await handle(event, config));
            }
            catch (error)
            {
                // ⚠ 넘기다 실패하면 그 이벤트 바로 앞까지만 커서를 옮기고 이번 차례를 끝낸다. 다음 차례(시계)가 그 이벤트부터 다시 넘긴다
                console.error(`[kernel] 작업 이벤트를 넘기지 못했어요(${event.seq})`, error);

                if (event.seq - 1 > cursor)
                {
                    await config.store.advanceLogCursor(TASK_WATCH_CONSUMER, config.tenantId, cursor, event.seq - 1);
                }

                return steps;
            }
        }

        // ⚠ 이 코드가 모르는 종류의 줄은 `events` 에서 빠지므로 읽은 끝(`through`)으로 옮긴다. 넘기는 동안 덧붙은 이벤트(감시자가 돌린 담당 해제 · 맡긴 담당하기)는
        //   다음 차례를 기다리지 않고 이어 읽는다. 더 읽을 것이 없으면 끝낸다
        if (read.through <= cursor || !(await config.store.advanceLogCursor(TASK_WATCH_CONSUMER, config.tenantId, cursor, read.through)))
        {
            return steps;
        }
    }
});

/** 빠른 길. 작업을 바꾼 직후 감시자를 부른다. 실패해도 이벤트는 남아 시계가 넘긴다 */
export const watchAfterWrite = async (config: KernelConfig): Promise<void> =>
{
    await watchTasks(config).catch((error: unknown) => console.error("[kernel] 작업 감시자를 곧바로 실행하지 못했어요", error));
};

/** 턴이 끝날 때(`turns.ts` · `durable.ts`) 부른다. 담당자가 그 작업을 하던 턴이 멈췄으면 `turn.stopped` 를 덧붙이고(`recordStoppedTurn`) 감시자를 곧바로 부른다 */
export const noteStoppedTurn = async (sessionId: string, turn: ReadonlyArray<SessionEvent>, config: KernelConfig): Promise<void> =>
{
    if ((await recordStoppedTurn(sessionId, turn, config)) !== undefined)
    {
        await watchAfterWrite(config);
    }
};
