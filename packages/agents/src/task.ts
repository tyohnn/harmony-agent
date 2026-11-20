import { Schema } from "effect";

import { Actor, sameActor } from "./team";

/**
 * 프로젝트 보드의 작업(2026-11-20, `docs/research/프로젝트-보드-계획.md` 「작업」). 프로젝트 하나가 보드 하나이고, 계획은 상태를 가진 작업들의 트리다.
 *
 * ⚠ **기다림은 저장하지 않는다.** 앞선 작업이 남은 할 일을 기다림이라고 부르고, 읽을 때 앞선 작업의 상태로 판정한다(`readiness`).
 * ⚠ **담당은 끝낼 때까지 이어지고, 막혀도 담당자를 놓지 않는다.** 풀리면 같은 담당자가 작업 세션의 맥락을 이어 간다. 막힌 작업은 동시 진행 수에 세지 않는다.
 * ⚠ **사람은 무엇이든 한다.** 프로젝트를 다루는 사람이 한 명이라서다(계획의 「누가 무엇을 하나」). 에이전트는 담당자이거나 부모의 담당자일 때만 한다.
 * ⚠ 이 파일은 판정만 한다. 쓰기는 Store 포트(`store-tasks.ts`)가 읽은 버전(`revision`)이 지금과 같을 때만 하고, 두 구현이 같은 규칙(`applyTask`)을 쓴다.
 */

/**
 * 작업의 상태. ⚠ DB 의 `os.task.status` 와 짝이다(`supabase/migrations/20261120002000_task.sql` 의 `task_status_check`). 한쪽을 고치면 다른 쪽도 고친다.
 */
export const TASK_STATUSES = ["todo", "in_progress", "blocked", "done", "failed", "canceled"] as const;

/** 막힘의 종류. ⚠ DB 의 `os.task.block_kind` 와 짝이다(같은 마이그레이션의 `task_block_kind_check`) */
export const BLOCK_KINDS = ["needs_input", "awaiting_approval"] as const;

/**
 * 글의 상한. ⚠ DB 의 검사와 짝이다(같은 마이그레이션의 `task_title_check` · `task_brief_check` · `task_block_reason_check` · `task_result_check` · `task_idempotency_key_check`)
 */
export const TASK_TEXT_LIMITS = { title: 200, brief: 10_000, reason: 2000, result: 2000, idempotencyKey: 200 } as const;

/**
 * 트리와 담당의 한도(계획의 「한도」). 깊이는 DB 의 `task_depth_check` 와 짝이고, 나머지는 이 판정만 지킨다.
 * 동시 진행은 에이전트 하나가 막히지 않은 채 진행 중인 작업 수이고, 지금의 자기 스레드 3개 한도를 대신한다.
 */
export const TASK_LIMITS = { depth: 4, children: 15, project: 300, active: 3 } as const;

export const TaskStatus = Schema.Literals(TASK_STATUSES);

export type TaskStatus = typeof TaskStatus.Type;

export const BlockKind = Schema.Literals(BLOCK_KINDS);

export type BlockKind = typeof BlockKind.Type;

export const TaskBlock = Schema.Struct({ kind: BlockKind, reason: Schema.String });

export type TaskBlock = typeof TaskBlock.Type;

export const Task = Schema.Struct({
    id: Schema.String,
    tenantId: Schema.String,
    projectId: Schema.String,
    /** 부모 작업. 없으면 뿌리 작업이다 */
    parentId: Schema.optionalKey(Schema.String),
    /** 뿌리가 1 이다. 4 까지 */
    depth: Schema.Number,
    title: Schema.String,
    /** 작업 스레드의 뿌리 글이 될 브리프 */
    brief: Schema.String,
    status: TaskStatus,
    /** 막힘의 종류와 이유. 막힘일 때만 있다 */
    block: Schema.optionalKey(TaskBlock),
    /** 담당자. 진행 중 · 막힘이면 늘 있고, 끝난 작업은 끝낸 담당자를 남긴다. 할 일에는 없다 */
    assignee: Schema.optionalKey(Actor),
    /** 담당 후보(고용한 에이전트). 있으면 그 에이전트와 사람만 담당한다 */
    candidateId: Schema.optionalKey(Schema.String),
    /** 끝낸 결과 한 줄 */
    result: Schema.optionalKey(Schema.String),
    dueAt: Schema.optionalKey(Schema.String),
    /** 작업 스레드의 뿌리 메시지 */
    threadId: Schema.optionalKey(Schema.String),
    /** 앞선 작업(이 작업이 기다리는 같은 프로젝트의 작업)의 번호. 번호 차례다 */
    needs: Schema.Array(Schema.String),
    /** 형제 사이의 차례. 작은 것이 앞이다 */
    ordinal: Schema.Number,
    /** 바뀔 때마다 1 씩 는다. 쓰기는 읽은 버전이 지금과 같을 때만 된다 */
    revision: Schema.Number,
    idempotencyKey: Schema.optionalKey(Schema.String),
    createdBy: Actor,
    createdAt: Schema.String,
    updatedAt: Schema.String,
});

export type Task = typeof Task.Type;

/**
 * 작업을 다루는 쪽. 하모니는 뿌리 작업을 만들고 푸는 자리가 있어 다른 에이전트와 가른다. 커널이 명부(`managedInstanceIds`)로 정한다.
 */
export type TaskActor =
    | { readonly kind: "person"; readonly userId: string }
    | { readonly kind: "harmony"; readonly instanceId: string }
    | { readonly kind: "agent"; readonly instanceId: string };

/** 담당자 칸에 적는 모양 */
export const actorOfTask = (actor: TaskActor): Actor =>
    (actor.kind === "person" ? { type: "user", userId: actor.userId } : { type: "instance", instanceId: actor.instanceId });

/** 고침 하나. `null` 은 그 칸을 비운다. 두 DB 구현이 `applyTask` 로 같은 규칙을 쓴다 */
export interface TaskPatch
{
    readonly status?: TaskStatus;
    readonly block?: TaskBlock | null;
    readonly assignee?: Actor | null;
    readonly result?: string | null;
    readonly title?: string;
    readonly brief?: string;
    readonly candidateId?: string | null;
    readonly dueAt?: string | null;
    readonly threadId?: string | null;
    readonly ordinal?: number;
    readonly now: string;
}

export const isFinished = (status: TaskStatus): boolean => status === "done" || status === "failed" || status === "canceled";

const isAssignee = (task: Pick<Task, "assignee">, actor: TaskActor): boolean => task.assignee !== undefined && sameActor(task.assignee, actorOfTask(actor));

const byId = (tasks: ReadonlyArray<Task>, id: string | undefined): Task | undefined => (id === undefined ? undefined : tasks.find((each) => each.id === id));

/** 부모의 담당자인가. 뿌리 작업은 부모가 없어 아무도 아니다 */
const leadsParent = (task: Pick<Task, "parentId">, actor: TaskActor, tasks: ReadonlyArray<Task>): boolean =>
{
    const parent = byId(tasks, task.parentId);

    return parent !== undefined && isAssignee(parent, actor);
};

/** 부모의 담당자 자리(풀기 · 앞선 작업 · 취소 · 다시 열기): 부모의 담당자, 뿌리 작업이면 하모니. 사람은 늘 이 자리다 */
const decidesFor = (task: Pick<Task, "parentId">, actor: TaskActor, tasks: ReadonlyArray<Task>): boolean =>
    actor.kind === "person" || (task.parentId === undefined ? actor.kind === "harmony" : leadsParent(task, actor, tasks));

export type Readiness =
    | { readonly kind: "ready" }
    | { readonly kind: "waiting"; readonly on: ReadonlyArray<string> }
    | { readonly kind: "not_todo" };

/**
 * 할 일을 지금 담당할 수 있는가. 앞선 작업이 모두 완료여야 하고, 하나라도 남았으면 기다림이다.
 *
 * ⚠ **취소 · 실패한 앞선 작업은 완료로 치지 않는다.** 기다리는 작업을 그대로 둘지, 앞선 작업을 바꿀지는 부모의 담당자가 정한다. 목록에 없는 앞선 작업도 남은 것으로 본다.
 */
export const readiness = (task: Pick<Task, "status" | "needs">, tasks: ReadonlyArray<Pick<Task, "id" | "status">>): Readiness =>
{
    if (task.status !== "todo")
    {
        return { kind: "not_todo" };
    }

    const on = task.needs.filter((need) => tasks.find((each) => each.id === need)?.status !== "done");

    return on.length === 0 ? { kind: "ready" } : { kind: "waiting", on };
};

/** 그 고용한 에이전트가 지금 진행 중인 작업 수. 막힌 작업은 세지 않는다 */
export const activeCount = (tasks: ReadonlyArray<Pick<Task, "status" | "assignee">>, instanceId: string): number =>
    tasks.filter((each) => each.status === "in_progress" && each.assignee?.type === "instance" && each.assignee.instanceId === instanceId).length;

/** 자식이 모두 끝났는가. 끝나도 부모는 저절로 완료되지 않고, 담당자가 검토하고 닫는다(완료는 증명이 아니라 주장이다) */
export const childrenSettled = (task: Pick<Task, "id">, tasks: ReadonlyArray<Pick<Task, "parentId" | "status">>): boolean =>
    tasks.filter((each) => each.parentId === task.id).every((each) => isFinished(each.status));

export type TaskAction =
    | { readonly kind: "claim" }
    | { readonly kind: "release" }
    | { readonly kind: "block"; readonly block: TaskBlock }
    | { readonly kind: "unblock" }
    | { readonly kind: "complete"; readonly result: string }
    | { readonly kind: "fail"; readonly result?: string }
    | { readonly kind: "cancel" }
    | { readonly kind: "reopen" };

export interface TaskScene
{
    /** 그 작업과 같은 프로젝트의 작업들. 부모 · 자식 · 앞선 작업을 여기서 찾는다 */
    readonly tasks: ReadonlyArray<Task>;
    /** 행위자가 지금 진행 중인 작업 수(프로젝트를 넘어 센다, `activeCount`). 에이전트가 담당할 때만 본다 */
    readonly active?: number;
}

export type TransitionRefusal =
    | "wrong_status" | "forbidden" | "waiting" | "candidate" | "busy"
    | "reason_missing" | "result_missing" | "result_multiline" | "too_long" | "open_children";

export type TransitionVerdict =
    | { readonly kind: "ok"; readonly patch: Omit<TaskPatch, "now"> }
    | { readonly kind: "refused"; readonly reason: TransitionRefusal };

const refused = (reason: TransitionRefusal): TransitionVerdict => ({ kind: "refused", reason });

/** 결과 한 줄을 다듬는다. 앞뒤 빈칸을 떼고, 비었거나 여러 줄이거나 길면 거절의 이유다 */
const resultLine = (text: string): string | TransitionRefusal =>
{
    const trimmed = text.trim();

    if (trimmed === "")
    {
        return "result_missing";
    }

    if (/[\r\n]/.test(trimmed))
    {
        return "result_multiline";
    }

    return trimmed.length > TASK_TEXT_LIMITS.result ? "too_long" : trimmed;
};

const isRefusal = (value: string): value is TransitionRefusal => value === "result_missing" || value === "result_multiline" || value === "too_long";

const claim = (task: Task, actor: TaskActor, scene: TaskScene): TransitionVerdict =>
{
    if (actor.kind !== "person" && task.candidateId !== undefined && task.candidateId !== actor.instanceId)
    {
        return refused("candidate");
    }

    if (readiness(task, scene.tasks).kind !== "ready")
    {
        return refused("waiting");
    }

    if (actor.kind !== "person" && (scene.active ?? 0) >= TASK_LIMITS.active)
    {
        return refused("busy");
    }

    return { kind: "ok", patch: { status: "in_progress", assignee: actorOfTask(actor) } };
};

const block = (next: TaskBlock): TransitionVerdict =>
{
    const reason = next.reason.trim();

    if (reason === "")
    {
        return refused("reason_missing");
    }

    return reason.length > TASK_TEXT_LIMITS.reason ? refused("too_long") : { kind: "ok", patch: { status: "blocked", block: { kind: next.kind, reason } } };
};

const complete = (task: Task, text: string, scene: TaskScene): TransitionVerdict =>
{
    const result = resultLine(text);

    if (isRefusal(result))
    {
        return refused(result);
    }

    return childrenSettled(task, scene.tasks) ? { kind: "ok", patch: { status: "done", result } } : refused("open_children");
};

const fail = (text: string | undefined): TransitionVerdict =>
{
    if (text === undefined || text.trim() === "")
    {
        return { kind: "ok", patch: { status: "failed" } };
    }

    const result = resultLine(text);

    return isRefusal(result) ? refused(result) : { kind: "ok", patch: { status: "failed", result } };
};

/** 그 동작을 할 수 있는 상태 */
const FROM: { readonly [K in TaskAction["kind"]]: ReadonlyArray<TaskStatus> } = {
    claim: ["todo"],
    release: ["in_progress", "blocked"],
    block: ["in_progress"],
    unblock: ["blocked"],
    complete: ["in_progress"],
    fail: ["in_progress"],
    cancel: ["todo", "in_progress", "blocked"],
    reopen: ["done", "failed", "canceled"],
};

/** 그 동작을 할 수 있는 쪽(계획의 「누가 무엇을 하나」). 담당하기의 후보 · 한도는 `claim` 이 따로 본다 */
const allowed = (task: Task, action: TaskAction, actor: TaskActor, tasks: ReadonlyArray<Task>): boolean =>
{
    if (actor.kind === "person")
    {
        return true;
    }

    switch (action.kind)
    {
        case "claim":
            return true;
        case "release":
        case "block":
        case "complete":
        case "fail":
            return isAssignee(task, actor);
        case "unblock":
            // ⚠ 승인을 기다리는 막힘은 사람만 푼다. 에이전트의 글은 승인이 아니다
            return task.block?.kind === "needs_input" && decidesFor(task, actor, tasks);
        case "cancel":
        case "reopen":
            // ⚠ 뿌리 작업은 하모니가 부모의 담당자 자리를 맡는다(사람이 정했다, 2026-11-20)
            return decidesFor(task, actor, tasks);
    }
};

/**
 * 작업 하나에 동작 하나를 하면 어떻게 바뀌는가. 상태 → 하는 쪽 → 동작마다의 조건 차례로 본다. 쓰기는 이 고침을 읽은 버전으로 `updateTask` 에 넘긴다.
 */
export const transition = (task: Task, action: TaskAction, actor: TaskActor, scene: TaskScene): TransitionVerdict =>
{
    if (!FROM[action.kind].includes(task.status))
    {
        return refused("wrong_status");
    }

    if (!allowed(task, action, actor, scene.tasks))
    {
        return refused("forbidden");
    }

    switch (action.kind)
    {
        case "claim":
            return claim(task, actor, scene);
        case "release":
            return { kind: "ok", patch: { status: "todo", assignee: null, block: null } };
        case "block":
            return block(action.block);
        case "unblock":
            return { kind: "ok", patch: { status: "in_progress", block: null } };
        case "complete":
            return complete(task, action.result, scene);
        case "fail":
            return fail(action.result);
        case "cancel":
            return { kind: "ok", patch: { status: "canceled", block: null } };
        case "reopen":
            return { kind: "ok", patch: { status: "todo", assignee: null, block: null, result: null } };
    }
};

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

export type ApplyOutcome =
    | { readonly kind: "updated"; readonly task: Task; readonly from: TaskStatus }
    | { readonly kind: "conflict"; readonly task: Task };

/**
 * 읽은 버전(`expected`)이 지금과 같을 때만 고침을 붙이고 버전을 1 올린다. 어긋나면 아무것도 바꾸지 않고 지금 작업과 함께 충돌로 답한다.
 * 그래서 둘이 같은 버전을 읽고 함께 담당해도 한쪽만 이긴다. 두 DB 구현이 같은 규칙을 쓴다.
 */
export const applyTask = (task: Task, expected: number, patch: TaskPatch): ApplyOutcome =>
{
    if (task.revision !== expected)
    {
        return { kind: "conflict", task };
    }

    const { block: _block, assignee: _assignee, result: _result, candidateId: _candidateId, dueAt: _dueAt, threadId: _threadId, ...rest } = task;
    const keep = <V>(next: V | null | undefined, current: V | undefined): V | undefined => (next === undefined ? current : next ?? undefined);
    const block = keep(patch.block, task.block);
    const assignee = keep(patch.assignee, task.assignee);
    const result = keep(patch.result, task.result);
    const candidateId = keep(patch.candidateId, task.candidateId);
    const dueAt = keep(patch.dueAt, task.dueAt);
    const threadId = keep(patch.threadId, task.threadId);

    return {
        kind: "updated",
        from: task.status,
        task: {
            ...rest,
            ...(patch.status === undefined ? {} : { status: patch.status }),
            ...(patch.title === undefined ? {} : { title: patch.title }),
            ...(patch.brief === undefined ? {} : { brief: patch.brief }),
            ...(patch.ordinal === undefined ? {} : { ordinal: patch.ordinal }),
            ...(block === undefined ? {} : { block }),
            ...(assignee === undefined ? {} : { assignee }),
            ...(result === undefined ? {} : { result }),
            ...(candidateId === undefined ? {} : { candidateId }),
            ...(dueAt === undefined ? {} : { dueAt }),
            ...(threadId === undefined ? {} : { threadId }),
            revision: task.revision + 1,
            updatedAt: patch.now,
        },
    };
};
