import { randomUUID } from "node:crypto";

import { actorOfTask, canCreate, channelAgents, readiness, transition, type Actor, type ChannelScope, type Project, type Task, type TaskAction, type TaskActor } from "@os-playground/agents";

import type { SpeakerRef } from "@os-playground/session";

import { personOf, type KernelConfig } from "./config";
import { tieRootSessions } from "./root-sessions";
import { turnPerson } from "./system-tools/relay-chain";
import { applyTaskAction, projectOf, projectTasks, taskActorOf, type TaskActExtra, type TaskOutcome } from "./task-act";
import { raisedThreadAgent } from "./task-thread-open";
import { watchAfterWrite } from "./task-watch";

export { projectTasks, taskActorOf, type TaskActExtra, type TaskOutcome, type TaskRefusal } from "./task-act";

/**
 * 프로젝트 보드의 작업을 다루는 커널의 길(2026-11-23, `docs/research/프로젝트-보드-계획.md` 2단계). 에이전트의 작업 도구(`system-tools/task.ts`)와
 * 사람의 창구(`/api/projects/[id]/tasks`)가 같은 함수를 지나 도메인의 판정(`canCreate` · `transition`)을 받는다.
 *
 * ⚠ **판정은 도메인이 한다.** 여기서는 재료(같은 프로젝트의 작업 · 하는 쪽 · 동시 진행 수)를 모으고, 쓰기는 읽은 버전으로 `updateTask` 에 넘긴다.
 * ⚠ **하는 쪽은 프로젝트의 코디네이터면 하모니다**(`taskActorOf`). 프로젝트의 코디네이터는 늘 하모니다(2026-11-17).
 * ⚠ 바뀐 뒤의 일(작업 스레드 열기 · 보고 · 담당자 실행)은 `task-threads.ts` 의 `afterTaskChange` 가 한다. 동작의 몸통은 `task-act.ts` 이고, 여기의 길은
 *    바꾼 뒤 작업 감시자를 곧바로 부른다(빠른 길). 감시자는 몸통만 가져와 두 모듈이 서로를 가져오지 않는다.
 */

/** 그 스레드가 작업 스레드면 그 작업. 작업 스레드는 프로젝트의 작업 가운데 그 스레드를 가리키는 것 하나다 */
export const taskOfThread = async (projectId: string, threadId: string, config: KernelConfig): Promise<Task | undefined> =>
    (await projectTasks(projectId, config)).find((task) => task.threadId === threadId);

/** 만들 작업 */
export interface TaskDraft
{
    readonly title: string;
    readonly brief?: string;
    readonly parentId?: string;
    readonly needs?: ReadonlyArray<string>;
    /** 담당 후보(그 프로젝트의 에이전트 구성원) */
    readonly candidateId?: string;
    readonly dueAt?: string;
    readonly idempotencyKey?: string;
    /** 이미 있는 스레드를 작업으로 올린다. 그 스레드가 작업 스레드가 되고 그 스레드의 에이전트가 담당자다 */
    readonly threadId?: string;
    /** 만들기를 부른 세션(작업 도구). 그 턴의 사람이 만들기를 시킨 사람이다 */
    readonly sessionId?: string;
}

/**
 * 그 쓰기를 시킨 사람(3단계 리뷰). 사람이 행위자면 그 사람, 에이전트가 사람이 말한 턴에서 쓴 것이면 그 사람(`turnPerson`)이고, 사람 없는 턴이면 없다. 로그의 토픽에 실려
 * 작업 감시자가 그 쓰기로 준비된 할 일의 작업 스레드를 그 사람이 있는 턴으로 연다
 */
const writerPerson = async (by: Actor, sessionId: string | undefined, config: KernelConfig): Promise<SpeakerRef | undefined> =>
{
    if (by.type === "user")
    {
        const name = personOf(config)?.userId === by.userId ? personOf(config)?.name : (await config.store.listMembers(config.tenantId)).find((member) => member.userId === by.userId)?.name;

        return { userId: by.userId, name: name ?? "" };
    }

    return sessionId === undefined ? undefined : turnPerson(sessionId, config);
};

/** 프로젝트의 에이전트 구성원(코디네이터와 더한 에이전트)인가 */
const staffs = (project: Project, instanceId: string): boolean => channelAgents(project).includes(instanceId);

const holder = globalThis as typeof globalThis & { osPlaygroundRaises?: Map<string, Promise<unknown>> };

/** 같은 스레드를 올리는 일을 이 프로세스 안에서 한 줄로 세운다. 서버가 여럿이면 올린 뒤의 확인(`taken`)이 둘째를 거절한다 */
const inLine = async <T>(key: string, work: () => Promise<T>): Promise<T> =>
{
    holder.osPlaygroundRaises ??= new Map();

    const lines = holder.osPlaygroundRaises;
    const current = (lines.get(key) ?? Promise.resolve()).catch(() => undefined).then(work);
    const settled = current.catch(() => undefined);

    lines.set(key, settled);
    void settled.then(() =>
    {
        if (lines.get(key) === settled)
        {
            lines.delete(key);
        }
    });

    return current;
};

/**
 * 작업을 만든다. 뿌리는 하모니와 사람만, 자식은 부모의 담당자와 사람만 만든다(`canCreate`). 스레드를 주면 그 스레드를 작업으로 올린다: 그 프로젝트의 끝나지 않은
 * 스레드이고 다른 작업이 가리키지 않아야 하며, 그 스레드의 에이전트가 담당자가 되어 진행 중으로 선다.
 */
export const createProjectTask = async (projectId: string, draft: TaskDraft, by: Actor, config: KernelConfig, now: Date = new Date()): Promise<TaskOutcome> =>
{
    const outcome = await (draft.threadId === undefined ? createIn(projectId, draft, by, config, now) : inLine(`${config.tenantId}/${draft.threadId}`, () => createIn(projectId, draft, by, config, now)));

    // ⚠ 준비된 할 일이 생겼을 수 있다. 작업 감시자를 곧바로 부른다(빠른 길, 3단계)
    if (outcome.kind === "ok")
    {
        await watchAfterWrite(config);
    }

    return outcome;
};

const createIn = async (projectId: string, draft: TaskDraft, by: Actor, config: KernelConfig, now: Date): Promise<TaskOutcome> =>
{
    const person = await writerPerson(by, draft.sessionId, config);
    const project = await projectOf(projectId, config);

    if (project === undefined)
    {
        return { kind: "missing" };
    }

    const tasks = await projectTasks(projectId, config);
    const verdict = canCreate({ ...(draft.parentId === undefined ? {} : { parentId: draft.parentId }), ...(draft.needs === undefined ? {} : { needs: draft.needs }) }, taskActorOf(project, by), tasks);

    if (verdict.kind === "refused")
    {
        return verdict;
    }

    if (draft.candidateId !== undefined && !staffs(project, draft.candidateId))
    {
        return { kind: "refused", reason: "candidate_missing" };
    }

    const raised = draft.threadId === undefined ? undefined : await raisedThreadAgent(projectId, draft.threadId, tasks, config);

    if (raised !== undefined && raised.kind === "refused")
    {
        return raised;
    }

    const created = await config.store.createTask(config.tenantId, {
        id: randomUUID(),
        projectId,
        title: draft.title.trim(),
        ...(draft.brief === undefined ? {} : { brief: draft.brief.trim() }),
        ...(draft.parentId === undefined ? {} : { parentId: draft.parentId }),
        ...(draft.needs === undefined ? {} : { needs: draft.needs }),
        ...(draft.candidateId === undefined ? {} : { candidateId: draft.candidateId }),
        ...(draft.dueAt === undefined ? {} : { dueAt: draft.dueAt }),
        ...(draft.idempotencyKey === undefined ? {} : { idempotencyKey: draft.idempotencyKey }),
        createdBy: by,
        ...(person === undefined ? {} : { onBehalfOf: person.userId }),
        now: now.toISOString(),
    });

    if (created === undefined)
    {
        return { kind: "missing" };
    }

    if (raised === undefined || draft.threadId === undefined)
    {
        return { kind: "ok", task: created };
    }

    // ⚠ 올린 스레드는 이미 그 에이전트가 일하는 자리라 담당하기의 판정(앞선 작업 · 동시 진행)을 지나지 않고 그 에이전트를 담당자로 적는다
    const updated = await config.store.updateTask(config.tenantId, created.id, created.revision, { status: "in_progress", assignee: raised.assignee, threadId: draft.threadId, now: now.toISOString(), by, ...(person === undefined ? {} : { onBehalfOf: person.userId }) });
    // ⚠ 둘이 함께 같은 스레드를 올렸으면 그 스레드를 먼저 가진 작업이 있는 쪽이 진다. 올리지 못한 작업은 지워 반쯤 선 작업을 남기지 않는다(리뷰 2026-11-23)
    const taken = updated.kind === "updated" && (await projectTasks(projectId, config)).some((task) => task.threadId === draft.threadId && task.id !== created.id);

    if (updated.kind !== "updated" || taken)
    {
        await config.store.deleteTask(config.tenantId, created.id);

        return updated.kind === "conflict" ? updated : { kind: "refused", reason: taken ? "thread_taken" : "thread_missing" };
    }

    await tieRootSessions(draft.threadId, updated.task.id, config);

    return { kind: "ok", task: updated.task, thread: { messageId: draft.threadId } };
};

/** 작업 하나에 동작 하나를 하고(`applyTaskAction`), 바뀌었으면 작업 감시자를 곧바로 부른다(빠른 길, 3단계) */
export const actOnTask = async (taskId: string, action: TaskAction, by: Actor, config: KernelConfig, extra: TaskActExtra = {}, now: Date = new Date()): Promise<TaskOutcome> =>
{
    const person = extra.onBehalfOf ?? await writerPerson(by, extra.sessionId, config);
    const outcome = await applyTaskAction(taskId, action, by, config, { ...extra, ...(person === undefined ? {} : { onBehalfOf: person }) }, now);

    if (outcome.kind === "ok")
    {
        await watchAfterWrite(config);
    }

    return outcome;
};

/** 보드의 줄 하나에 준비 판정을 붙인다(기다림은 저장하지 않는다) */
export const withReadiness = (task: Task, tasks: ReadonlyArray<Task>): Task & { readonly waitingOn?: ReadonlyArray<string> } =>
{
    const ready = readiness(task, tasks);

    return ready.kind === "waiting" ? { ...task, waitingOn: ready.on } : task;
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
export const completeThreadTask = async (root: { readonly id: string; readonly channel: ChannelScope }, actor: TaskActor, result: string, config: KernelConfig, caller: { readonly sessionId?: string } = {}, now: Date = new Date()): Promise<ThreadTaskDone> =>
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

    const by = actor.kind === "system" ? undefined : actorOfTask(actor);
    const person = by === undefined ? undefined : await writerPerson(by, caller.sessionId, config);
    const updated = await config.store.updateTask(config.tenantId, task.id, task.revision, { ...verdict.patch, now: now.toISOString(), ...(by === undefined ? {} : { by }), ...(person === undefined ? {} : { onBehalfOf: person.userId }) });

    if (updated.kind !== "updated")
    {
        return { kind: "refused", reason: "conflict" };
    }

    // ⚠ 기다리던 할 일이 준비됐을 수 있다. 작업 감시자를 곧바로 부른다(빠른 길, 3단계)
    await watchAfterWrite(config);

    return { kind: "done", task: updated.task };
};
