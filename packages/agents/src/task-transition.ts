import { childrenSettled, decidesFor, isAssignee, leadsParent, actorOfTask, readiness, TASK_LIMITS, TASK_TEXT_LIMITS, type Task, type TaskActor, type TaskBlock, type TaskPatch, type TaskStatus } from "./task";

/**
 * 작업의 전이(2026-11-20, `docs/research/프로젝트-보드-계획.md` 「누가 무엇을 하나」). 모양과 준비 판정은 `task.ts`, 만들기와 앞선 작업은 `task-plan.ts` 다.
 */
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

/** 다듬은 결과 한 줄이거나 거절의 이유. 결과 글이 거절 이유와 같은 글이어도 결과로 읽히게 둘을 칸으로 가른다 */
type ResultLine = { readonly kind: "line"; readonly text: string } | { readonly kind: "refused"; readonly reason: TransitionRefusal };

/** 결과 한 줄을 다듬는다. 앞뒤 빈칸을 떼고, 비었거나 여러 줄이거나 길면 거절의 이유다 */
const resultLine = (text: string): ResultLine =>
{
    const trimmed = text.trim();

    if (trimmed === "")
    {
        return { kind: "refused", reason: "result_missing" };
    }

    if (/[\r\n]/.test(trimmed))
    {
        return { kind: "refused", reason: "result_multiline" };
    }

    return trimmed.length > TASK_TEXT_LIMITS.result ? { kind: "refused", reason: "too_long" } : { kind: "line", text: trimmed };
};

const claim = (task: Task, actor: TaskActor, scene: TaskScene): TransitionVerdict =>
{
    if (actor.kind === "system")
    {
        return refused("forbidden");
    }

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

    if (result.kind === "refused")
    {
        return refused(result.reason);
    }

    return childrenSettled(task, scene.tasks) ? { kind: "ok", patch: { status: "done", result: result.text } } : refused("open_children");
};

const fail = (text: string | undefined): TransitionVerdict =>
{
    if (text === undefined || text.trim() === "")
    {
        return { kind: "ok", patch: { status: "failed" } };
    }

    const result = resultLine(text);

    return result.kind === "refused" ? refused(result.reason) : { kind: "ok", patch: { status: "failed", result: result.text } };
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

    // ⚠ 커널은 담당한 세션이 실패하면 담당을 놓게 하고, 사람이 멈추면 사람을 기다리는 막힘으로 둔다(3단계, 작업 감시자의 `stopVerdict`)
    if (actor.kind === "system")
    {
        return action.kind === "release" || action.kind === "block";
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
