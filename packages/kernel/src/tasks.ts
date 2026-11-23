import { randomUUID } from "node:crypto";

import {
    activeCount,
    canCreate,
    channelAgents,
    coordinatorOf,
    readiness,
    transition,
    type Actor,
    type CreateRefusal,
    type Project,
    type Task,
    type TaskAction,
    type TaskActor,
    type TransitionRefusal,
} from "@os-playground/agents";

import type { KernelConfig } from "./config";
import { raisedThreadAgent, type TaskThread } from "./task-thread-open";
import { afterTaskChange } from "./task-threads";
import { watchAfterWrite } from "./task-watch";

/**
 * 프로젝트 보드의 작업을 다루는 커널의 길(2026-11-23, `docs/research/프로젝트-보드-계획.md` 2단계). 에이전트의 작업 도구(`system-tools/task.ts`)와
 * 사람의 창구(`/api/projects/[id]/tasks`)가 같은 함수를 지나 도메인의 판정(`canCreate` · `transition`)을 받는다.
 *
 * ⚠ **판정은 도메인이 한다.** 여기서는 재료(같은 프로젝트의 작업 · 하는 쪽 · 동시 진행 수)를 모으고, 쓰기는 읽은 버전으로 `updateTask` 에 넘긴다.
 * ⚠ **하는 쪽은 프로젝트의 코디네이터면 하모니다**(`taskActorOf`). 프로젝트의 코디네이터는 늘 하모니다(2026-11-17).
 * ⚠ 바뀐 뒤의 일(작업 스레드 열기 · 보고 · 담당자 실행)은 `task-threads.ts` 의 `afterTaskChange` 가 한다.
 */
export type TaskRefusal = TransitionRefusal | CreateRefusal | "candidate_missing" | "thread_missing" | "thread_taken" | "thread_closed";

export type TaskOutcome =
    | { readonly kind: "ok"; readonly task: Task; readonly thread?: TaskThread }
    | { readonly kind: "refused"; readonly reason: TaskRefusal }
    /** 버전이 어긋났다. 지금 작업을 다시 읽고 다시 판정한다 */
    | { readonly kind: "conflict"; readonly task: Task }
    | { readonly kind: "missing" };

/** 그 프로젝트에서 작업을 다루는 쪽 */
export const taskActorOf = (project: Pick<Project, "coordinator" | "invitees">, actor: Actor): TaskActor =>
{
    if (actor.type === "user")
    {
        return { kind: "person", userId: actor.userId };
    }

    return actor.instanceId === coordinatorOf(project) ? { kind: "harmony", instanceId: actor.instanceId } : { kind: "agent", instanceId: actor.instanceId };
};

const projectOf = async (projectId: string, config: KernelConfig): Promise<Project | undefined> =>
    config.store.getProject(config.tenantId, projectId);

/** 그 프로젝트의 작업 모두(보드). 없는 프로젝트면 빈 목록이다 */
export const projectTasks = async (projectId: string, config: KernelConfig): Promise<ReadonlyArray<Task>> => config.store.listTasks(config.tenantId, { projectId });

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
}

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
    const updated = await config.store.updateTask(config.tenantId, created.id, created.revision, { status: "in_progress", assignee: raised.assignee, threadId: draft.threadId, now: now.toISOString() });
    // ⚠ 둘이 함께 같은 스레드를 올렸으면 그 스레드를 먼저 가진 작업이 있는 쪽이 진다. 올리지 못한 작업은 지워 반쯤 선 작업을 남기지 않는다(리뷰 2026-11-23)
    const taken = updated.kind === "updated" && (await projectTasks(projectId, config)).some((task) => task.threadId === draft.threadId && task.id !== created.id);

    if (updated.kind !== "updated" || taken)
    {
        await config.store.deleteTask(config.tenantId, created.id);

        return updated.kind === "conflict" ? updated : { kind: "refused", reason: taken ? "thread_taken" : "thread_missing" };
    }

    return { kind: "ok", task: updated.task, thread: { messageId: draft.threadId } };
};

/** 동작에 실을 것. 막힘을 풀 때의 답, 그 동작을 부른 세션(작업 도구), 작업 감시자가 부른 것인지 */
export interface TaskActExtra
{
    readonly answer?: string;
    readonly sessionId?: string;
    /** 작업 감시자 안에서 부른 동작이다. 감시자를 다시 부르지 않는다(같은 줄에서 저 자신을 기다리게 된다) */
    readonly watched?: boolean;
}

/**
 * 작업 하나에 동작 하나를 한다. 판정은 도메인의 `transition` 이고, 담당하기면 하는 쪽의 동시 진행 수(프로젝트를 넘어)를 센다. 바뀌면 그 뒤의 일
 * (작업 스레드 · 보고 · 담당자 실행)을 `afterTaskChange` 가 한다.
 */
export const actOnTask = async (taskId: string, action: TaskAction, by: Actor, config: KernelConfig, extra: TaskActExtra = {}, now: Date = new Date()): Promise<TaskOutcome> =>
{
    const task = await config.store.getTask(config.tenantId, taskId);
    const project = task === undefined ? undefined : await projectOf(task.projectId, config);

    if (task === undefined || project === undefined)
    {
        return { kind: "missing" };
    }

    const actor = taskActorOf(project, by);
    const tasks = await projectTasks(task.projectId, config);
    // ⚠ 동시 진행 3개는 작업 스레드에서 일하는 에이전트만 센다. 하모니는 모든 프로젝트의 뿌리를 채널 세션에서 이끌고 스레드에서 일하지 않는다(2026-11-23)
    const active = action.kind === "claim" && actor.kind === "agent" ? activeCount(await config.store.listTasks(config.tenantId, { assignee: by }), actor.instanceId) : undefined;
    const verdict = transition(task, action, actor, { tasks, ...(active === undefined ? {} : { active }) });

    if (verdict.kind === "refused")
    {
        return verdict;
    }

    // ⚠ 바꾼 쪽(`by`)은 로그의 토픽에만 실린다. 작업 감시자가 스스로 한 정리를 스스로에게 보고하지 않으려고 읽는다
    const updated = await config.store.updateTask(config.tenantId, task.id, task.revision, { ...verdict.patch, now: now.toISOString(), by });

    switch (updated.kind)
    {
        case "updated":
        {
            const thread = await afterTaskChange({ task: updated.task, from: updated.from, action, actor, by, project }, config, extra, now);

            if (extra.watched !== true)
            {
                await watchAfterWrite(config);
            }

            return { kind: "ok", task: thread?.task ?? updated.task, ...(thread?.thread === undefined ? {} : { thread: thread.thread }) };
        }
        case "conflict":
            return updated;
        default:
            return { kind: "missing" };
    }
};

/** 보드의 줄 하나에 준비 판정을 붙인다(기다림은 저장하지 않는다) */
export const withReadiness = (task: Task, tasks: ReadonlyArray<Task>): Task & { readonly waitingOn?: ReadonlyArray<string> } =>
{
    const ready = readiness(task, tasks);

    return ready.kind === "waiting" ? { ...task, waitingOn: ready.on } : task;
};
