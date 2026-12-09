import {
    type Actor,
    type Project,
    type Task,
    type TaskAction,
    type TaskActor,
} from "@os-playground/agents";

import type { SpeakerRef } from "@os-playground/session";

import type { KernelConfig } from "./config";
import { reopenRootSessions } from "./root-sessions";
import { reportUp, settleThread } from "./task-reports";
import { openTaskThread, type TaskThread } from "./task-thread-open";
import { runAssignee } from "./task-unblock";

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
export const afterTaskChange = async (change: TaskChange, config: KernelConfig, extra: { readonly answer?: string; readonly sessionId?: string; readonly onBehalfOf?: SpeakerRef }, now: Date): Promise<{ readonly task: Task; readonly thread: TaskThread } | undefined> =>
{
    const { task, action, actor, by } = change;

    switch (action.kind)
    {
        case "claim":
            return actor.kind === "agent" ? openTaskThread(task, actor.instanceId, config, { ...(extra.sessionId === undefined ? {} : { sessionId: extra.sessionId }), ...(extra.onBehalfOf === undefined ? {} : { onBehalfOf: extra.onBehalfOf }) }, now) : undefined;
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
                await reopenRootSessions(task.threadId, config);
            }

            return undefined;
        default:
            return undefined;
    }
};
