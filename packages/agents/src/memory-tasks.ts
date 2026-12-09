import { inTenant, ofTenant, type LedgerState } from "./ledger";
import { forgetDeletedTasks } from "./memory-session-work";
import type { TaskStore } from "./store-tasks";
import { applyTask, soundTask, TASK_LIMITS, threadFits, type Task } from "./task";
import { needsFit, tidyNeeds } from "./task-plan";
import { sameActor } from "./roster";

/**
 * 메모리 DB 의 프로젝트 보드 작업(2026-11-20). Postgres 의 `os.task` · `os.task_need` 와 같은 규칙이다(`store-tasks.ts`).
 *
 * ⚠ 앞선 작업은 표를 따로 두지 않고 작업의 `needs` 에 둔다. 작업을 지우면 남은 작업의 `needs` 에서도 걷는다(Postgres 는 외래 키가 함께 지운다).
 * ⚠ 멱등 키는 (조직, 프로젝트)마다 하나이고, 다시 쓴 이가 처음 만든 이와 같을 때만 처음 작업을 돌려준다.
 * ⚠ 읽고 쓰는 사이에 기다림이 없어(`await` 가 없다) 한 프로세스 안에서는 함께 담당해도 한쪽만 이긴다.
 */
const oldestFirst = (left: Task, right: Task): number => left.createdAt.localeCompare(right.createdAt) || left.ordinal - right.ordinal || left.id.localeCompare(right.id);

export const memoryTasks = (state: LedgerState, save: () => void): TaskStore =>
{
    const inProject = (tenantId: string, projectId: string): ReadonlyArray<Task> => Object.values(state.tasks).filter((each) => each.tenantId === tenantId && each.projectId === projectId);
    const instanceHere = (tenantId: string, instanceId: string | null | undefined): boolean =>
        instanceId === undefined || instanceId === null || ofTenant(state.agentInstances, tenantId, instanceId) !== undefined;
    const keep = (task: Task): Task =>
    {
        state.tasks = { ...state.tasks, [task.id]: task };
        save();

        return structuredClone(task);
    };
    const needsHere = (tenantId: string, task: Pick<Task, "id" | "projectId">, needs: ReadonlyArray<string>): boolean =>
        needsFit(task, needs, needs.flatMap((need) => ofTenant(state.tasks, tenantId, need) ?? []));
    const isReady = (task: Task): boolean => task.status === "todo" && task.needs.every((need) => state.tasks[need]?.status === "done");

    return {
        createTask: async (tenantId, draft) =>
        {
            const replay = draft.idempotencyKey === undefined
                ? undefined
                : Object.values(state.tasks).find((each) => each.tenantId === tenantId && each.projectId === draft.projectId && each.idempotencyKey === draft.idempotencyKey);

            // ⚠ 멱등 키는 (조직, 프로젝트)마다다. 같은 키라도 만든 이가 다르면 그 작업을 돌려주지 않는다
            if (replay !== undefined)
            {
                return sameActor(replay.createdBy, draft.createdBy) ? structuredClone(replay) : undefined;
            }

            const parent = draft.parentId === undefined ? undefined : ofTenant(state.tasks, tenantId, draft.parentId);
            const depth = parent === undefined ? 1 : parent.depth + 1;
            const needs = tidyNeeds(draft.needs ?? []);
            const siblings = inProject(tenantId, draft.projectId).filter((each) => each.parentId === draft.parentId);
            const task: Task = {
                id: draft.id,
                tenantId,
                projectId: draft.projectId,
                ...(draft.parentId === undefined ? {} : { parentId: draft.parentId }),
                depth,
                title: draft.title,
                brief: draft.brief ?? "",
                status: "todo",
                ...(draft.candidateId === undefined ? {} : { candidateId: draft.candidateId }),
                ...(draft.dueAt === undefined ? {} : { dueAt: draft.dueAt }),
                needs,
                ordinal: siblings.reduce((max, each) => Math.max(max, each.ordinal), 0) + 1,
                revision: 1,
                ...(draft.idempotencyKey === undefined ? {} : { idempotencyKey: draft.idempotencyKey }),
                createdBy: structuredClone(draft.createdBy),
                createdAt: draft.now,
                updatedAt: draft.now,
            };
            const valid = ofTenant(state.projects, tenantId, draft.projectId) !== undefined
                && (draft.parentId === undefined || parent?.projectId === draft.projectId)
                && depth <= TASK_LIMITS.depth
                && needsHere(tenantId, task, needs)
                && inTenant(state, tenantId, draft.createdBy)
                && instanceHere(tenantId, draft.candidateId)
                && state.tasks[draft.id] === undefined
                && soundTask(task);

            return valid ? keep(task) : undefined;
        },
        listTasks: async (tenantId, filter) =>
            structuredClone(Object.values(state.tasks)
                .filter((each) => each.tenantId === tenantId && (filter.projectId === undefined || each.projectId === filter.projectId) && (filter.assignee === undefined || (each.assignee !== undefined && sameActor(each.assignee, filter.assignee))))
                .sort(oldestFirst)),
        getTask: async (tenantId, id) =>
        {
            const found = ofTenant(state.tasks, tenantId, id);

            return found === undefined ? undefined : structuredClone(found);
        },
        updateTask: async (tenantId, id, expected, patch) =>
        {
            const found = ofTenant(state.tasks, tenantId, id);

            if (found === undefined)
            {
                return { kind: "missing" };
            }

            const outcome = applyTask(found, expected, structuredClone(patch));

            if (outcome.kind === "conflict")
            {
                return { kind: "conflict", task: structuredClone(found) };
            }

            const threadHere = patch.threadId === undefined || patch.threadId === null
                || threadFits(found.projectId, state.channelMessages.find((message) => message.tenantId === tenantId && message.id === patch.threadId));
            const referencesHere = (patch.assignee === undefined || patch.assignee === null || inTenant(state, tenantId, patch.assignee)) && instanceHere(tenantId, patch.candidateId) && threadHere;

            return referencesHere && soundTask(outcome.task) ? { kind: "updated", from: outcome.from, task: keep(outcome.task) } : { kind: "invalid" };
        },
        claimNextTask: async (tenantId, projectId, assignee, now) =>
        {
            if (!inTenant(state, tenantId, assignee))
            {
                return undefined;
            }

            const next = inProject(tenantId, projectId)
                .filter((each) => isReady(each) && (assignee.type === "user" || each.candidateId === undefined || each.candidateId === assignee.instanceId))
                .sort(oldestFirst)[0];
            const claimed = next === undefined ? undefined : applyTask(next, next.revision, { status: "in_progress", assignee, now });

            return claimed?.kind === "updated" ? keep(claimed.task) : undefined;
        },
        setTaskNeeds: async (tenantId, id, needs, now) =>
        {
            const found = ofTenant(state.tasks, tenantId, id);

            if (found === undefined)
            {
                return { kind: "missing" };
            }

            const tidied = tidyNeeds(needs);

            if (!needsHere(tenantId, found, tidied))
            {
                return { kind: "invalid" };
            }

            const task = keep({ ...found, needs: tidied, revision: found.revision + 1, updatedAt: now });

            return { kind: "set", task, ready: isReady(task) };
        },
        deleteTask: async (tenantId, id) =>
        {
            if (ofTenant(state.tasks, tenantId, id) === undefined)
            {
                return false;
            }

            const removed = new Set([id]);
            let grew = true;

            while (grew)
            {
                const before = removed.size;

                Object.values(state.tasks).filter((each) => each.parentId !== undefined && removed.has(each.parentId)).forEach((each) => removed.add(each.id));
                grew = removed.size > before;
            }

            state.tasks = Object.fromEntries(Object.entries(state.tasks)
                .filter(([key]) => !removed.has(key))
                .map(([key, each]) => [key, each.needs.some((need) => removed.has(need)) ? { ...each, needs: each.needs.filter((need) => !removed.has(need)) } : each]));
            forgetDeletedTasks(state, removed);
            save();

            return true;
        },
    };
};
