import { byId, decidesFor, isAssignee, TASK_LIMITS, type Task, type TaskActor } from "./task";

/**
 * 작업 만들기와 앞선 작업 바꾸기의 판정(2026-11-20, `docs/research/프로젝트-보드-계획.md` 「위계」 · 「한도」). 모양은 `task.ts`, 전이는 `task-transition.ts` 다.
 */
export type CreateRefusal = "forbidden" | "parent_missing" | "too_deep" | "too_many_children" | "too_many_tasks" | "foreign_need" | "cycle";

export type CreateVerdict =
    | { readonly kind: "ok"; readonly depth: number }
    | { readonly kind: "refused"; readonly reason: CreateRefusal };

/** 부모 사슬(가까운 것부터) */
const ancestors = (task: Pick<Task, "parentId">, tasks: ReadonlyArray<Task>): ReadonlyArray<Task> =>
{
    const chain: Array<Task> = [];
    let parent = byId(tasks, task.parentId);

    while (parent !== undefined && !chain.includes(parent))
    {
        chain.push(parent);
        parent = byId(tasks, parent.parentId);
    }

    return chain;
};

/**
 * 작업을 새로 만들 수 있는가. `tasks` 는 그 프로젝트의 작업 모두다.
 *
 * ⚠ 뿌리 작업은 하모니와 사람만, 자식 작업은 부모의 담당자와 사람만 만든다. 작업을 만든 이는 작업에 따로 적는다(스레드는 늘 하모니의 이름으로 열린다).
 * ⚠ 새 작업이 제 조상을 기다리면 고리다. 부모는 자식이 끝나야 완료하므로 둘 다 멈춘다.
 */
export const canCreate = (plan: { readonly parentId?: string; readonly needs?: ReadonlyArray<string> }, actor: TaskActor, tasks: ReadonlyArray<Task>): CreateVerdict =>
{
    const parent = byId(tasks, plan.parentId);

    if (plan.parentId !== undefined && parent === undefined)
    {
        return { kind: "refused", reason: "parent_missing" };
    }

    const permitted = actor.kind === "person" || (parent === undefined ? actor.kind === "harmony" : isAssignee(parent, actor));

    if (!permitted)
    {
        return { kind: "refused", reason: "forbidden" };
    }

    const depth = parent === undefined ? 1 : parent.depth + 1;
    const needs = plan.needs ?? [];
    const lineage = parent === undefined ? [] : [parent, ...ancestors(parent, tasks)];

    if (depth > TASK_LIMITS.depth)
    {
        return { kind: "refused", reason: "too_deep" };
    }

    if (parent !== undefined && tasks.filter((each) => each.parentId === parent.id).length >= TASK_LIMITS.children)
    {
        return { kind: "refused", reason: "too_many_children" };
    }

    if (tasks.length >= TASK_LIMITS.project)
    {
        return { kind: "refused", reason: "too_many_tasks" };
    }

    if (needs.some((need) => byId(tasks, need) === undefined))
    {
        return { kind: "refused", reason: "foreign_need" };
    }

    return needs.some((need) => lineage.some((each) => each.id === need)) ? { kind: "refused", reason: "cycle" } : { kind: "ok", depth };
};

/**
 * 「X 가 Y 를 기다린다」의 화살표. 앞선 작업(X → 앞선 작업)과, 부모는 자식이 끝나야 완료하므로 부모 → 자식이다. `override` 는 바꿀 작업의 앞선 작업을 갈아 끼운다.
 */
const waitsOn = (tasks: ReadonlyArray<Task>, override: { readonly id: string; readonly needs: ReadonlyArray<string> }) => (id: string): ReadonlyArray<string> =>
    [...(id === override.id ? override.needs : byId(tasks, id)?.needs ?? []), ...tasks.filter((each) => each.parentId === id).map((each) => each.id)];

export type NeedsRefusal = "forbidden" | "foreign_need" | "cycle";

/**
 * 작업의 앞선 작업을 통째로 바꿀 수 있는가. 부모의 담당자(뿌리 작업이면 하모니)와 사람이 정하고, 같은 프로젝트의 작업만 가리키며, 서로를 기다리는 고리는 만들지 못한다.
 */
export const canSetNeeds = (task: Task, needs: ReadonlyArray<string>, actor: TaskActor, tasks: ReadonlyArray<Task>): { readonly kind: "ok" } | { readonly kind: "refused"; readonly reason: NeedsRefusal } =>
{
    if (!decidesFor(task, actor, tasks))
    {
        return { kind: "refused", reason: "forbidden" };
    }

    if (needs.some((need) => byId(tasks, need) === undefined))
    {
        return { kind: "refused", reason: "foreign_need" };
    }

    const next = waitsOn(tasks, { id: task.id, needs });
    const seen = new Set<string>();
    const stack = [...needs];

    while (stack.length > 0)
    {
        const current = stack.pop() ?? task.id;

        if (current === task.id)
        {
            return { kind: "refused", reason: "cycle" };
        }

        if (!seen.has(current))
        {
            seen.add(current);
            stack.push(...next(current));
        }
    }

    return { kind: "ok" };
};

/** 앞선 작업의 번호를 다듬는다. 겹친 번호는 하나로, 번호 차례로. 두 DB 구현이 같은 차례로 적는다 */
export const tidyNeeds = (needs: ReadonlyArray<string>): ReadonlyArray<string> => [...new Set(needs)].sort();

/** 앞선 작업이 모두 그 프로젝트의 다른 작업인가. `found` 는 그 조직에서 그 번호들로 찾은 작업이다(DB 가 조직으로 좁혀 읽는다) */
export const needsFit = (task: Pick<Task, "id" | "projectId">, needs: ReadonlyArray<string>, found: ReadonlyArray<Pick<Task, "id" | "projectId">>): boolean =>
    needs.every((need) => need !== task.id && found.some((each) => each.id === need && each.projectId === task.projectId));
