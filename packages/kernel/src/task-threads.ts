import {
    actorOfTask,
    transition,
    type Actor,
    type ChannelScope,
    type Project,
    type Task,
    type TaskAction,
    type TaskActor,
} from "@os-playground/agents";

import type { KernelConfig } from "./config";
import { reportUp, settleThread } from "./task-reports";
import { openTaskThread, type TaskThread } from "./task-thread-open";
import { runAssignee } from "./task-unblock";
import { watchAfterWrite } from "./task-watch";

/**
 * 작업이 바뀐 뒤의 일(2026-11-23, `docs/research/프로젝트-보드-계획.md` 「스레드와 작업」 · 「소통」). 판정은 끝났고 여기서는 스레드와 세션을 움직인다.
 *
 * - **담당하기**: 작업 스레드를 연다(`task-thread-open.ts`). 하모니와 사람이 담당하면 스레드를 열지 않는다
 *   (하모니는 채널 세션에서 이끌고, 사람은 스레드에서 일하지 않는다).
 * - **막기 · 끝내기**: 부모의 담당자에게 보고한다(`task-reports.ts`).
 * - **풀기**: 담당자를 그 작업 스레드에서 실행한다(`task-unblock.ts`).
 */
export interface TaskChange
{
    readonly task: Task;
    readonly from: Task["status"];
    readonly action: TaskAction;
    readonly actor: TaskActor;
    readonly by: Actor;
    readonly project: Project;
}

const kindLabel = (kind: string): string => (kind === "needs_input" ? "답이 필요해요" : "사람의 승인이 필요해요");

/** 작업이 바뀐 뒤의 일. 담당하기로 작업 스레드를 열었으면 그 스레드와 바뀐 작업을 돌려준다 */
export const afterTaskChange = async (change: TaskChange, config: KernelConfig, extra: { readonly answer?: string; readonly sessionId?: string }, now: Date): Promise<{ readonly task: Task; readonly thread: TaskThread } | undefined> =>
{
    const { task, action, actor, by } = change;

    switch (action.kind)
    {
        case "claim":
            return actor.kind === "agent" ? openTaskThread(task, actor.instanceId, config, extra.sessionId, now) : undefined;
        case "block":
            if (by.type === "instance")
            {
                await reportUp(task, `「${task.title}」 작업이 막혔어요(${kindLabel(action.block.kind)}): ${action.block.reason.trim()}`, by.instanceId, extra.sessionId, config);
            }

            return undefined;
        case "unblock":
            await runAssignee(task, extra.answer?.trim() || "막힘이 풀렸어요. 이어서 해 주세요.", by, extra.sessionId, config);

            return undefined;
        case "complete":
        case "fail":
            await settleThread(task, by, extra.sessionId, config, now);

            return undefined;
        case "reopen":
            if (task.threadId !== undefined)
            {
                await config.store.reopenThread(config.tenantId, task.threadId);
            }

            return undefined;
        default:
            return undefined;
    }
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
export const completeThreadTask = async (root: { readonly id: string; readonly channel: ChannelScope }, actor: TaskActor, result: string, config: KernelConfig, now: Date = new Date()): Promise<ThreadTaskDone> =>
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

    const updated = await config.store.updateTask(config.tenantId, task.id, task.revision, { ...verdict.patch, now: now.toISOString(), ...(actor.kind === "system" ? {} : { by: actorOfTask(actor) }) });

    if (updated.kind !== "updated")
    {
        return { kind: "refused", reason: "conflict" };
    }

    // ⚠ 기다리던 할 일이 준비됐을 수 있다. 작업 감시자를 곧바로 부른다(빠른 길, 3단계)
    await watchAfterWrite(config);

    return { kind: "done", task: updated.task };
};
