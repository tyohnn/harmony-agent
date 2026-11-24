import { Schema } from "effect";

import type { ChannelScope } from "./channel";
import { Actor, sameActor } from "./roster";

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
 *
 * ⚠ **시스템(커널)은 담당 해제와 막기만 한다**(2026-11-23, 3단계). 담당한 세션이 오류로 실패하면 작업 감시자가 그 작업을 할 일로 돌리고, 사람이 멈추면
 *    사람을 기다리는 막힘으로 둔다. 담당자가 되지도, 일을 대신 끝내지도, 앞선 작업을 바꾸지도 않는다.
 */
export type TaskActor =
    | { readonly kind: "person"; readonly userId: string }
    | { readonly kind: "harmony"; readonly instanceId: string }
    | { readonly kind: "agent"; readonly instanceId: string }
    | { readonly kind: "system" };

/** 담당자가 될 수 있는 쪽. 시스템은 담당자가 되지 않는다 */
export type AssigneeActor = Exclude<TaskActor, { readonly kind: "system" }>;

/** 담당자 칸에 적는 모양 */
export const actorOfTask = (actor: AssigneeActor): Actor =>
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
    /**
     * 이 고침을 한 쪽(2026-11-23, 3단계). 작업 줄에는 적지 않고 조직의 로그에만 토픽(`actorTopic`)으로 싣는다. 작업 감시자가 그 쪽이 스스로 한 정리를
     * 그 쪽에게 다시 보고하지 않으려고 읽는다
     */
    readonly by?: Actor;
    /** 이 고침을 시킨 사람(사람 행위자이거나 그 턴의 사람, 3단계 리뷰). `by` 처럼 로그의 토픽(`onBehalfTopic`)에만 싣는다 */
    readonly onBehalfOf?: string;
}

export const isFinished = (status: TaskStatus): boolean => status === "done" || status === "failed" || status === "canceled";

export const isAssignee = (task: Pick<Task, "assignee">, actor: TaskActor): boolean => actor.kind !== "system" && task.assignee !== undefined && sameActor(task.assignee, actorOfTask(actor));

export const byId = (tasks: ReadonlyArray<Task>, id: string | undefined): Task | undefined => (id === undefined ? undefined : tasks.find((each) => each.id === id));

/** 부모의 담당자인가. 뿌리 작업은 부모가 없어 아무도 아니다 */
export const leadsParent = (task: Pick<Task, "parentId">, actor: TaskActor, tasks: ReadonlyArray<Task>): boolean =>
{
    const parent = byId(tasks, task.parentId);

    return parent !== undefined && isAssignee(parent, actor);
};

/** 부모의 담당자 자리(풀기 · 앞선 작업 · 취소 · 다시 열기): 부모의 담당자, 뿌리 작업이면 하모니. 사람은 늘 이 자리다 */
export const decidesFor = (task: Pick<Task, "parentId">, actor: TaskActor, tasks: ReadonlyArray<Task>): boolean =>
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

const within = (text: string | undefined, limit: number): boolean => text === undefined || text.length <= limit;

/** ISO 8601 의 시각(`2026-11-20T03:00:00.000Z` · `+09:00`). 두 DB 구현이 같은 글만 받게 꼴을 좁힌다(Postgres 는 `now` · `tomorrow` 같은 말도 받는다) */
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/;

const isTime = (text: string | undefined): boolean => text === undefined || (ISO_TIME.test(text) && !Number.isNaN(Date.parse(text)));

/**
 * 줄의 모양이 DB 의 검사와 맞는가(`20261120002000_task.sql`). 두 구현이 쓰기 전에 같은 규칙으로 보고, 맞지 않으면 쓰지 않는다.
 * 막힘이면 막힘의 이유가, 진행 중 · 막힘이면 담당자가 있고, 할 일에는 담당자가 없다.
 */
export const soundTask = (task: Task): boolean =>
    task.title.trim() !== "" && within(task.title, TASK_TEXT_LIMITS.title) && within(task.brief, TASK_TEXT_LIMITS.brief)
    && within(task.result, TASK_TEXT_LIMITS.result) && within(task.block?.reason, TASK_TEXT_LIMITS.reason) && task.block?.reason !== ""
    && within(task.idempotencyKey, TASK_TEXT_LIMITS.idempotencyKey) && task.idempotencyKey !== "" && isTime(task.dueAt)
    && (task.status === "blocked") === (task.block !== undefined)
    && ((task.status === "in_progress" || task.status === "blocked") ? task.assignee !== undefined : true)
    && (task.status === "todo" ? task.assignee === undefined : true)
    && task.depth >= 1 && task.depth <= TASK_LIMITS.depth && (task.parentId === undefined) === (task.depth === 1);

/** 작업 스레드의 뿌리 메시지가 그 프로젝트 채널의 것인가. `message` 는 그 조직에서 번호로 찾은 메시지다(없으면 `undefined`) */
export const threadFits = (projectId: string, message: { readonly channel: ChannelScope } | undefined): boolean =>
    message !== undefined && message.channel.kind === "project" && message.channel.projectId === projectId;
