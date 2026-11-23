import { canEditPurpose, canSeeChannel, rootTaskCards, type ChannelScope, type RootTaskCard, type Task, type TaskAction } from "@os-playground/agents";

import { rosterOf } from "./access";
import { personOf, type KernelConfig } from "./config";
import { channelRefusal } from "./project-control";
import { actOnTask, createProjectTask, projectTasks, withReadiness, type TaskDraft, type TaskOutcome } from "./tasks";

/**
 * 사람의 보드 창구(2026-11-23, `docs/research/프로젝트-보드-계획.md` 2단계). 창의 `/api/projects/[id]/tasks` 가 호출한다. 보드 화면은 4단계라 아직 창구만 있다.
 *
 * ⚠ **판정은 에이전트의 작업 도구와 같은 길(`createProjectTask` · `actOnTask`)을 지난다.** 사람은 무엇이든 하지만(프로젝트를 다루는 사람이 한 명이다),
 *    그 사람은 그 프로젝트를 만든 사람이어야 한다(`canEditPurpose`, 다른 조직원은 보기만 한다 `view-only`, 2026-11-18).
 * ⚠ 볼 수 없는 프로젝트 · 다른 프로젝트의 작업은 없는 것(`missing`)이다.
 */
export interface ProjectBoard
{
    readonly tasks: ReadonlyArray<Task & { readonly waitingOn?: ReadonlyArray<string> }>;
    /** 채널 본문에 서는 뿌리 작업의 카드 */
    readonly cards: ReadonlyArray<RootTaskCard>;
    /** 호출한 사람이 보드를 고칠 수 있는가 */
    readonly editable: boolean;
}

const scopeOf = (projectId: string): ChannelScope => ({ kind: "project", projectId });

/** 보드. 없거나 볼 수 없는 프로젝트면 `undefined` 다 */
export const projectBoard = async (projectId: string, config: KernelConfig): Promise<ProjectBoard | undefined> =>
{
    const roster = await rosterOf(config);
    const scope = scopeOf(projectId);

    if (!canSeeChannel(config.principal, scope, roster) || !roster.projects.some((project) => project.id === projectId))
    {
        return undefined;
    }

    const tasks = await projectTasks(projectId, config);

    return { tasks: tasks.map((task) => withReadiness(task, tasks)), cards: rootTaskCards(tasks), editable: canEditPurpose(config.principal, scope, roster) };
};

export type BoardChange =
    | { readonly kind: "create"; readonly draft: TaskDraft }
    | { readonly kind: "act"; readonly taskId: string; readonly action: TaskAction; readonly answer?: string };

export type BoardChangeResult = TaskOutcome | { readonly kind: "view-only" | "not-member" } | { readonly kind: "invalid" };

/** 사람이 보드를 고친다. 만들기와 동작은 에이전트와 같은 도메인 판정을 지난다 */
export const changeBoard = async (projectId: string, change: BoardChange, config: KernelConfig, now: Date = new Date()): Promise<BoardChangeResult> =>
{
    const person = personOf(config);
    const roster = await rosterOf(config);
    const scope = scopeOf(projectId);

    if (person === undefined)
    {
        return { kind: "invalid" };
    }

    if (!canSeeChannel(config.principal, scope, roster) || !roster.projects.some((project) => project.id === projectId))
    {
        return { kind: "missing" };
    }

    if (!canEditPurpose(config.principal, scope, roster))
    {
        return { kind: channelRefusal(scope) };
    }

    const by = { type: "user", userId: person.userId } as const;

    if (change.kind === "create")
    {
        return createProjectTask(projectId, change.draft, by, config, now);
    }

    const task = await config.store.getTask(config.tenantId, change.taskId);

    if (task?.projectId !== projectId)
    {
        return { kind: "missing" };
    }

    return actOnTask(change.taskId, change.action, by, config, change.answer === undefined ? {} : { answer: change.answer }, now);
};
