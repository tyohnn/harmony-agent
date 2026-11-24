import {
    activeCount,
    coordinatorOf,
    transition,
    type Actor,
    type CreateRefusal,
    type Project,
    type Task,
    type TaskAction,
    type TaskActor,
    type TransitionRefusal,
} from "@os-playground/agents";

import type { SpeakerRef } from "@os-playground/session";

import type { KernelConfig } from "./config";
import type { TaskThread } from "./task-thread-open";
import { afterTaskChange } from "./task-threads";

/**
 * 작업 하나에 동작 하나를 하는 몸통(2026-11-23, `tasks.ts` 에서 나눴다). 작업 감시자(`task-watch.ts`)가 그 안에서 담당하기를 부르므로, 감시자를 부르는 길(`tasks.ts`)과
 * 나눠 두 모듈이 서로를 가져오지 않게 했다.
 *
 * ⚠ **판정은 도메인이 한다.** 여기서는 재료(같은 프로젝트의 작업 · 하는 쪽 · 동시 진행 수)를 모으고, 쓰기는 읽은 버전으로 `updateTask` 에 넘긴다.
 * ⚠ **하는 쪽은 프로젝트의 코디네이터면 하모니다**(`taskActorOf`). 프로젝트의 코디네이터는 늘 하모니다(2026-11-17).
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

export const projectOf = async (projectId: string, config: KernelConfig): Promise<Project | undefined> =>
    config.store.getProject(config.tenantId, projectId);

/** 그 프로젝트의 작업 모두(보드). 없는 프로젝트면 빈 목록이다 */
export const projectTasks = async (projectId: string, config: KernelConfig): Promise<ReadonlyArray<Task>> => config.store.listTasks(config.tenantId, { projectId });

/** 동작에 실을 것. 막힘을 풀 때의 답, 그 동작을 부른 세션(작업 도구) */
export interface TaskActExtra
{
    readonly answer?: string;
    readonly sessionId?: string;
    /**
     * 이 동작을 시킨 사람(3단계 리뷰). 사람 행위자이거나 그 턴의 사람이고, 작업 감시자는 할 일을 준비되게 만든 쓰기의 사람을 싣는다. 로그의 토픽에 싣고,
     * 담당하기로 연 작업 스레드의 첫 턴을 그 사람이 있는 턴으로 연다. 없으면 사람 없는 동작이다
     */
    readonly onBehalfOf?: SpeakerRef;
}

/**
 * 작업 하나에 동작 하나를 한다. 판정은 도메인의 `transition` 이고, 담당하기면 하는 쪽의 동시 진행 수(프로젝트를 넘어)를 센다. 바뀌면 그 뒤의 일
 * (작업 스레드 · 보고 · 담당자 실행)을 `afterTaskChange` 가 한다. 작업 감시자를 부르지 않는다. 감시자 밖의 길은 `tasks.ts` 의 `actOnTask` 를 쓴다
 */
export const applyTaskAction = async (taskId: string, action: TaskAction, by: Actor, config: KernelConfig, extra: TaskActExtra = {}, now: Date = new Date()): Promise<TaskOutcome> =>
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
    const updated = await config.store.updateTask(config.tenantId, task.id, task.revision, { ...verdict.patch, now: now.toISOString(), by, ...(extra.onBehalfOf === undefined ? {} : { onBehalfOf: extra.onBehalfOf.userId }) });

    switch (updated.kind)
    {
        case "updated":
        {
            const thread = await afterTaskChange({ task: updated.task, from: updated.from, action, actor, by, project }, config, extra, now);

            return { kind: "ok", task: thread?.task ?? updated.task, ...(thread?.thread === undefined ? {} : { thread: thread.thread }) };
        }
        case "conflict":
            return updated;
        default:
            return { kind: "missing" };
    }
};

