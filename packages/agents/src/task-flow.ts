import { mentionOf, threadReplyOf, type Callable, type ThreadAnswer, type ThreadSession } from "./channel";
import type { Actor } from "./roster";
import { byId, decidesFor, isFinished, type Task, type TaskActor, type TaskStatus } from "./task";

/**
 * 작업이 누구를 실행하는가(2026-11-23, `docs/research/프로젝트-보드-계획.md` 「소통」 · 결정 노트
 * `docs/decisions/2026-11-23-프로젝트는-보드이고-에이전트는-작업을-담당해-작업-스레드에서-일한다.md`). 모양과 전이는 `task.ts` · `task-transition.ts` 다.
 *
 * ⚠ **보고는 한 방향이다.** 끝남 · 막힘 · 중간 알림은 부모의 담당자(뿌리 작업이면 하모니)를 실행한다(`reportTarget`). 그 보고에 받은 이가 쓴 답은 보낸 스레드에
 *    서기만 하고 담당자를 실행하지 않는다. 담당자를 실행하는 것은 막힘을 풀거나 일을 더 시키는 말뿐이다(`downwardWrite`). 그래서 인사가 오가는 고리가 서지 않는다.
 * ⚠ **스레드에 쓴 말은 그 스레드의 에이전트(작업이면 담당자)만 실행한다**(`taskThreadReplyOf`). 멘션은 사람만 하고, 에이전트가 쓴 글의 멘션은 아무도 부르지 않는다.
 * ⚠ 일이 오가는 횟수에는 한도를 두지 않는다(2026-11-20, 사람의 결정). 고리는 위의 두 규칙이 구조로 막는다.
 */
export type ReportTarget =
    /** 프로젝트의 코디네이터(하모니)의 채널 세션 */
    | { readonly kind: "coordinator" }
    /** 부모를 담당한 다른 에이전트가 그 부모 작업에서 일하는 세션 */
    | { readonly kind: "lead"; readonly instanceId: string; readonly sessionId: string }
    /** 부모를 담당한 사람. 실행할 세션이 없다 */
    | { readonly kind: "person"; readonly userId: string };

/**
 * 그 작업의 보고(끝남 · 막힘 · 중간 알림)를 받을 이. 부모의 담당자이고, 뿌리 작업이거나 부모를 아무도 담당하지 않았거나 부모의 담당자가 하모니면 하모니다.
 * 부모를 담당한 에이전트에게 그 부모 작업의 세션이 아직 없으면(커널이 열지 못했다) 하모니가 받는다. 세션은 (작업, 에이전트)마다 하나다(INV-AGENT-02).
 */
export interface WorkSessionRef
{
    readonly sessionId: string;
    readonly taskId?: string;
    readonly instanceId?: string;
}

export const reportTarget = (task: Pick<Task, "parentId">, tasks: ReadonlyArray<Task>, coordinatorId: string | undefined, sessions: ReadonlyArray<WorkSessionRef>): ReportTarget =>
{
    const parent = byId(tasks, task.parentId);
    const lead = parent?.assignee;

    if (parent === undefined || lead === undefined || isFinished(parent.status))
    {
        return { kind: "coordinator" };
    }

    if (lead.type === "user")
    {
        return { kind: "person", userId: lead.userId };
    }

    const session = sessions.find((each) => each.taskId === parent.id && each.instanceId === lead.instanceId);

    return lead.instanceId === coordinatorId || session === undefined ? { kind: "coordinator" } : { kind: "lead", instanceId: lead.instanceId, sessionId: session.sessionId };
};

export type DownwardVerdict =
    /** 진행 중인 담당자에게 일을 더 시킨다 */
    | { readonly kind: "assign" }
    /** `needs_input` 막힘을 풀고 그 답으로 담당자를 실행한다 */
    | { readonly kind: "unblock" }
    /**
     * `forbidden`: 부모의 담당자(뿌리 작업이면 하모니)가 아니다. `not_started`: 아직 아무도 담당하지 않았다. `finished`: 끝났다(다시 열거나 새 작업으로).
     * `approval`: 사람의 승인을 기다린다. 에이전트의 글은 승인이 아니다
     */
    | { readonly kind: "refused"; readonly reason: "forbidden" | "not_started" | "finished" | "approval" };

/**
 * 위에서 작업 스레드에 쓰는 말(하모니의 `thread.send`)이 담당자를 실행하는가. 부모의 담당자(뿌리 작업이면 하모니)만 쓰고, 진행 중이면 일 시키기,
 * `needs_input` 으로 막혔으면 풀기다. 그 밖의 상태에서는 담당자를 실행하지 않는다.
 */
export const downwardWrite = (task: Task, actor: TaskActor, tasks: ReadonlyArray<Task>): DownwardVerdict =>
{
    if (!decidesFor(task, actor, tasks))
    {
        return { kind: "refused", reason: "forbidden" };
    }

    const by: Readonly<Record<TaskStatus, DownwardVerdict>> = {
        todo: { kind: "refused", reason: "not_started" },
        in_progress: { kind: "assign" },
        blocked: task.block?.kind === "needs_input" ? { kind: "unblock" } : { kind: "refused", reason: "approval" },
        done: { kind: "refused", reason: "finished" },
        failed: { kind: "refused", reason: "finished" },
        canceled: { kind: "refused", reason: "finished" },
    };

    return by[task.status];
};

/**
 * 작업 스레드에 사람이 남긴 답을 받는 이. 멘션이 없으면 담당자이고(그 스레드의 세션이 있으면 잇고, 없으면 연다), 마지막으로 답한 이가 코디네이터여도 그렇다.
 * 사람이 멘션하면 `threadReplyOf` 그대로 멘션한 이다. 담당자가 그 채널의 에이전트 구성원이 아니면(사람이 담당했다) `threadReplyOf` 그대로다.
 */
export const taskThreadReplyOf = <T extends Callable>(text: string, roster: ReadonlyArray<T>, sessions: ReadonlyArray<ThreadSession>, coordinator: T | undefined, assigneeId: string | undefined): ThreadAnswer<T> =>
{
    const assignee = roster.find((member) => member.instanceId === assigneeId);

    if (assignee === undefined || mentionOf(text, roster) !== undefined)
    {
        return threadReplyOf(text, roster, sessions, coordinator);
    }

    const existing = sessions.find((session) => session.instanceId === assignee.instanceId);

    return existing === undefined ? { kind: "start", agent: assignee, text: text.trim() } : { kind: "continue", sessionId: existing.sessionId, text: text.trim() };
};

/** 채널 본문에 서는 뿌리 작업의 한 줄 카드 */
export interface RootTaskCard
{
    readonly taskId: string;
    readonly title: string;
    readonly status: TaskStatus;
    /** 마지막으로 바뀐 때. 카드는 이 때에 선다 */
    readonly at: string;
    readonly assignee?: Actor;
    readonly threadId?: string;
}

/**
 * 채널 본문의 뿌리 작업 카드. 뿌리 작업마다 하나이고 상태가 바뀌면 그 때로 옮겨 선다. 자식 작업은 서지 않는다(작은 작업은 보드에서만 본다).
 */
export const rootTaskCards = (tasks: ReadonlyArray<Task>): ReadonlyArray<RootTaskCard> =>
    tasks
        .filter((task) => task.parentId === undefined)
        .map((task) => ({
            taskId: task.id,
            title: task.title,
            status: task.status,
            at: task.updatedAt,
            ...(task.assignee === undefined ? {} : { assignee: task.assignee }),
            ...(task.threadId === undefined ? {} : { threadId: task.threadId }),
        }))
        .sort((left, right) => left.at.localeCompare(right.at) || left.taskId.localeCompare(right.taskId));
