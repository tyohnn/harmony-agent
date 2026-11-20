import type pg from "pg";

import { applyTask, needsFit, sameActor, soundTask, TASK_LIMITS, threadFits, tidyNeeds, type Actor, type Task, type TaskStore } from "@os-playground/agents";

import { actorValues, IN_TENANT, iso, toActor, type Database } from "./postgres-db";

/**
 * Postgres DB 의 프로젝트 보드 작업(`os.task` · `os.task_need`, `20261120002000`). `postgres-store.ts` 가 같은 풀을 넘겨 이 메서드들을 DB 에 펼친다.
 * 규칙은 메모리 DB(`memory-tasks.ts`)와 같고 계약 테스트 한 벌로 잰다.
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. 부모와 앞선 작업은 (번호, 조직, 프로젝트)의 외래 키라 다른 조직 · 프로젝트를 가리키지 못하지만, 던지기 전에 먼저 걸러 없는 것으로 답한다.
 * ⚠ 고치기와 앞선 작업 바꾸기는 지금 줄을 `for update` 로 잡고 도메인의 같은 규칙(`applyTask` · `soundTask`)으로 다음 줄을 지어 통째로 쓴다.
 * ⚠ 준비된 할 일 담당하기는 한 문장이다. 고른 줄을 `for update skip locked` 로 잡아, 함께 부른 쪽은 그 줄을 건너뛰고 다음 줄을 고른다.
 * ⚠ 멱등 키는 (조직, 프로젝트)마다 하나이고 `on conflict do nothing` 으로 넣는다. 함께 넣으면 뒤의 것은 앞의 것의 커밋을 기다렸다가 넣지 않고, 커밋된 줄을 다시 읽어
 *    만든 이가 같을 때만 돌려준다.
 */
interface TaskRow
{
    id: string;
    tenant_id: string;
    project_id: string;
    parent_id: string | null;
    depth: number;
    title: string;
    brief: string;
    status: Task["status"];
    block_kind: NonNullable<Task["block"]>["kind"] | null;
    block_reason: string | null;
    assignee_user_id: string | null;
    assignee_agent_instance_id: string | null;
    candidate_agent_instance_id: string | null;
    result: string | null;
    due_at: Date | null;
    thread_id: string | null;
    ordinal: number;
    revision: number;
    idempotency_key: string | null;
    created_by_user_id: string | null;
    created_by_agent_instance_id: string | null;
    created_at: Date;
    updated_at: Date;
    needs: Array<string>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isUuid = (value: string): boolean => UUID.test(value);

// ⚠ 앞선 작업은 uuid 차례로 싣는다. 소문자 16진 글의 차례와 같아 메모리 DB 의 차례와 맞는다
const SELECT = `select t.*, array(select n.needs_task_id::text from os.task_need n where n.task_id = t.id order by n.needs_task_id) as needs from os.task t`;

const ORDER = "order by t.created_at, t.ordinal, t.id";

const toTask = (row: TaskRow): Task => ({
    id: row.id,
    tenantId: row.tenant_id,
    projectId: row.project_id,
    ...(row.parent_id === null ? {} : { parentId: row.parent_id }),
    depth: row.depth,
    title: row.title,
    brief: row.brief,
    status: row.status,
    ...(row.block_kind === null || row.block_reason === null ? {} : { block: { kind: row.block_kind, reason: row.block_reason } }),
    ...(row.assignee_user_id === null && row.assignee_agent_instance_id === null ? {} : { assignee: toActor({ user_id: row.assignee_user_id, agent_instance_id: row.assignee_agent_instance_id }) }),
    ...(row.candidate_agent_instance_id === null ? {} : { candidateId: row.candidate_agent_instance_id }),
    ...(row.result === null ? {} : { result: row.result }),
    ...(row.due_at === null ? {} : { dueAt: iso(row.due_at) }),
    ...(row.thread_id === null ? {} : { threadId: row.thread_id }),
    needs: row.needs,
    ordinal: row.ordinal,
    revision: row.revision,
    ...(row.idempotency_key === null ? {} : { idempotencyKey: row.idempotency_key }),
    createdBy: toActor({ user_id: row.created_by_user_id, agent_instance_id: row.created_by_agent_instance_id }),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
});

const query = async <R extends pg.QueryResultRow>(client: pg.PoolClient, text: string, values: ReadonlyArray<unknown>): Promise<Array<R>> => (await client.query<R>(text, [...values])).rows;

/** 그 조직의 사람이나 고용한 에이전트인가. 비어 있으면 참이다 */
const actorHere = async (client: pg.PoolClient, tenantId: string, actor: Actor | null | undefined): Promise<boolean> =>
{
    if (actor === null || actor === undefined)
    {
        return true;
    }

    const [user, instance] = actorValues(actor);

    if (![user, instance].every((each) => each === null || isUuid(each)))
    {
        return false;
    }

    return (await query<{ ok: boolean }>(client, `select ${IN_TENANT("$2", "$3")} as ok`, [tenantId, user, instance]))[0]?.ok === true;
};

const instanceHere = async (client: pg.PoolClient, tenantId: string, instanceId: string | null | undefined): Promise<boolean> =>
    instanceId === null || instanceId === undefined || (isUuid(instanceId) && (await query(client, "select 1 from os.agent_instance where tenant_id = $1 and id = $2", [tenantId, instanceId])).length > 0);

/** 작업 스레드의 뿌리 메시지가 그 조직 · 그 프로젝트 채널의 것인가(도메인의 `threadFits`). 비우면 참이고, uuid 꼴이 아니면 묻지 않는다 */
const threadHere = async (client: pg.PoolClient, tenantId: string, projectId: string, threadId: string | null | undefined): Promise<boolean> =>
{
    if (threadId === null || threadId === undefined)
    {
        return true;
    }

    const [row] = isUuid(threadId) ? await query<{ team_id: string | null; project_id: string | null }>(client, "select team_id, project_id from os.channel_message where tenant_id = $1 and id = $2", [tenantId, threadId]) : [];
    const message = row === undefined ? undefined : { channel: row.project_id === null ? { kind: "team", teamId: row.team_id ?? "" } as const : { kind: "project", projectId: row.project_id } as const };

    return threadFits(projectId, message);
};

/** 앞선 작업이 모두 그 프로젝트의 다른 작업인가(도메인의 `needsFit`). 그 조직에서 번호로 찾은 줄만 넘긴다 */
const needsHere = async (client: pg.PoolClient, tenantId: string, task: Pick<Task, "id" | "projectId">, needs: ReadonlyArray<string>): Promise<boolean> =>
    needsFit(task, needs, (await query<{ id: string; project_id: string }>(client, "select id, project_id from os.task where tenant_id = $1 and id = any($2::uuid[])", [tenantId, needs.filter(isUuid)]))
        .map((row) => ({ id: row.id, projectId: row.project_id })));

const readyNow = async (client: pg.PoolClient, task: Task): Promise<boolean> =>
    task.status === "todo"
    && (await query(client, "select 1 from os.task_need n join os.task d on d.id = n.needs_task_id where n.task_id = $1 and d.status <> 'done'", [task.id])).length === 0;

const writeTask = async (client: pg.PoolClient, task: Task): Promise<void> =>
{
    const [assigneeUser, assigneeInstance] = actorValues(task.assignee);

    await query(client,
        `update os.task set title = $2, brief = $3, status = $4, block_kind = $5, block_reason = $6, assignee_user_id = $7, assignee_agent_instance_id = $8,
             candidate_agent_instance_id = $9, result = $10, due_at = $11, thread_id = $12, ordinal = $13, revision = $14, updated_at = $15
         where id = $1`,
        [task.id, task.title, task.brief, task.status, task.block?.kind ?? null, task.block?.reason ?? null, assigneeUser, assigneeInstance,
            task.candidateId ?? null, task.result ?? null, task.dueAt ?? null, task.threadId ?? null, task.ordinal, task.revision, task.updatedAt]);
};

export const postgresTasks = ({ rows, transaction }: Database): TaskStore =>
{
    const one = async (client: pg.PoolClient, tenantId: string, id: string, lock = false): Promise<Task | undefined> =>
    {
        const [row] = await query<TaskRow>(client, `${SELECT} where t.tenant_id = $1 and t.id = $2${lock ? " for update of t" : ""}`, [tenantId, id]);

        return row === undefined ? undefined : toTask(row);
    };
    /** 그 프로젝트에서 그 키로 만든 작업. 만든 이가 다르면 돌려주지 않는다 */
    const byKey = async (client: pg.PoolClient, tenantId: string, projectId: string, key: string, createdBy: Actor): Promise<Task | undefined> =>
    {
        const [row] = await query<TaskRow>(client, `${SELECT} where t.tenant_id = $1 and t.project_id = $2 and t.idempotency_key = $3`, [tenantId, projectId, key]);
        const found = row === undefined ? undefined : toTask(row);

        return found !== undefined && sameActor(found.createdBy, createdBy) ? found : undefined;
    };

    return {
        createTask: async (tenantId, draft) =>
        {
            if (![tenantId, draft.id, draft.projectId, ...(draft.parentId === undefined ? [] : [draft.parentId])].every(isUuid))
            {
                return undefined;
            }

            return transaction(async (client) =>
            {
                if (draft.idempotencyKey !== undefined && (await query(client, "select 1 from os.task where tenant_id = $1 and project_id = $2 and idempotency_key = $3", [tenantId, draft.projectId, draft.idempotencyKey])).length > 0)
                {
                    return byKey(client, tenantId, draft.projectId, draft.idempotencyKey, draft.createdBy);
                }

                const parent = draft.parentId === undefined ? undefined : await one(client, tenantId, draft.parentId);
                const needs = tidyNeeds(draft.needs ?? []);
                const [{ ordinal = 1 } = {}] = await query<{ ordinal: number }>(client,
                    "select coalesce(max(ordinal), 0) + 1 as ordinal from os.task where tenant_id = $1 and project_id = $2 and parent_id is not distinct from $3::uuid",
                    [tenantId, draft.projectId, draft.parentId ?? null]);
                const task: Task = {
                    id: draft.id,
                    tenantId,
                    projectId: draft.projectId,
                    ...(draft.parentId === undefined ? {} : { parentId: draft.parentId }),
                    depth: parent === undefined ? 1 : parent.depth + 1,
                    title: draft.title,
                    brief: draft.brief ?? "",
                    status: "todo",
                    ...(draft.candidateId === undefined ? {} : { candidateId: draft.candidateId }),
                    ...(draft.dueAt === undefined ? {} : { dueAt: draft.dueAt }),
                    needs,
                    ordinal,
                    revision: 1,
                    ...(draft.idempotencyKey === undefined ? {} : { idempotencyKey: draft.idempotencyKey }),
                    createdBy: draft.createdBy,
                    createdAt: draft.now,
                    updatedAt: draft.now,
                };
                const valid = (await query(client, "select 1 from os.project where tenant_id = $1 and id = $2", [tenantId, draft.projectId])).length > 0
                    && (draft.parentId === undefined || parent?.projectId === draft.projectId)
                    && task.depth <= TASK_LIMITS.depth
                    && soundTask(task)
                    && await needsHere(client, tenantId, task, needs)
                    && await actorHere(client, tenantId, draft.createdBy)
                    && await instanceHere(client, tenantId, draft.candidateId)
                    && (await query(client, "select 1 from os.task where id = $1", [draft.id])).length === 0;

                if (!valid)
                {
                    return undefined;
                }

                const [createdUser, createdInstance] = actorValues(draft.createdBy);
                const inserted = await query(client,
                    `insert into os.task (id, tenant_id, project_id, parent_id, depth, title, brief, status, candidate_agent_instance_id, due_at, ordinal, revision,
                                          idempotency_key, created_by_user_id, created_by_agent_instance_id, created_at, updated_at)
                     values ($1, $2, $3, $4, $5, $6, $7, 'todo', $8, $9, $10, 1, $11, $12, $13, $14, $14)
                     on conflict (tenant_id, project_id, idempotency_key) do nothing returning id`,
                    [task.id, tenantId, task.projectId, task.parentId ?? null, task.depth, task.title, task.brief, task.candidateId ?? null, task.dueAt ?? null,
                        task.ordinal, task.idempotencyKey ?? null, createdUser, createdInstance, task.createdAt]);

                // ⚠ 같은 키를 함께 넣은 쪽이 먼저 커밋했다. 그 줄을 돌려준다
                if (inserted.length === 0)
                {
                    return draft.idempotencyKey === undefined ? undefined : await byKey(client, tenantId, draft.projectId, draft.idempotencyKey, draft.createdBy);
                }

                await query(client, "insert into os.task_need (tenant_id, project_id, task_id, needs_task_id) select $1, $2, $3, unnest($4::uuid[])", [tenantId, task.projectId, task.id, [...needs]]);

                return one(client, tenantId, task.id);
            });
        },
        listTasks: async (tenantId, filter) =>
        {
            const [user, instance] = actorValues(filter.assignee);

            if (![tenantId, filter.projectId, user, instance].every((each) => each === undefined || each === null || isUuid(each)))
            {
                return [];
            }

            const found = await rows<TaskRow>(
                `${SELECT} where t.tenant_id = $1 and ($2::uuid is null or t.project_id = $2) and ($3::uuid is null or t.assignee_user_id = $3)
                   and ($4::uuid is null or t.assignee_agent_instance_id = $4) ${ORDER}`,
                [tenantId, filter.projectId ?? null, user, instance],
            );

            return found.map(toTask);
        },
        getTask: async (tenantId, id) =>
        {
            if (!isUuid(tenantId) || !isUuid(id))
            {
                return undefined;
            }

            const [row] = await rows<TaskRow>(`${SELECT} where t.tenant_id = $1 and t.id = $2`, [tenantId, id]);

            return row === undefined ? undefined : toTask(row);
        },
        updateTask: async (tenantId, id, expected, patch) =>
        {
            if (!isUuid(tenantId) || !isUuid(id))
            {
                return { kind: "missing" };
            }

            return transaction(async (client) =>
            {
                const current = await one(client, tenantId, id, true);

                if (current === undefined)
                {
                    return { kind: "missing" };
                }

                const outcome = applyTask(current, expected, patch);

                if (outcome.kind === "conflict")
                {
                    return outcome;
                }

                const valid = soundTask(outcome.task) && await actorHere(client, tenantId, patch.assignee) && await instanceHere(client, tenantId, patch.candidateId)
                    && await threadHere(client, tenantId, current.projectId, patch.threadId);

                if (!valid)
                {
                    return { kind: "invalid" };
                }

                await writeTask(client, outcome.task);

                return outcome;
            });
        },
        claimNextTask: async (tenantId, projectId, assignee, now) =>
        {
            const [user, instance] = actorValues(assignee);

            if (![tenantId, projectId, user ?? instance ?? ""].every(isUuid))
            {
                return undefined;
            }

            // ⚠ 다른 에이전트가 담당 후보인 작업은 건너뛴다. 사람($2)은 건너뛰지 않는다
            const [claimed] = await rows<{ id: string }>(
                `with next as (
                     select t.id from os.task t
                     where t.tenant_id = $1 and t.project_id = $4 and t.status = 'todo'
                       and ${IN_TENANT("$2", "$3")}
                       and ($2::uuid is not null or t.candidate_agent_instance_id is null or t.candidate_agent_instance_id = $3)
                       and not exists (select 1 from os.task_need n join os.task d on d.id = n.needs_task_id where n.task_id = t.id and d.status <> 'done')
                     ${ORDER}
                     limit 1
                     for update of t skip locked
                 )
                 update os.task set status = 'in_progress', assignee_user_id = $2, assignee_agent_instance_id = $3, revision = os.task.revision + 1, updated_at = $5
                 from next where os.task.id = next.id and os.task.status = 'todo'
                 returning os.task.id`,
                [tenantId, user, instance, projectId, now],
            );

            if (claimed === undefined)
            {
                return undefined;
            }

            const [row] = await rows<TaskRow>(`${SELECT} where t.tenant_id = $1 and t.id = $2`, [tenantId, claimed.id]);

            return row === undefined ? undefined : toTask(row);
        },
        setTaskNeeds: async (tenantId, id, needs, now) =>
        {
            if (!isUuid(tenantId) || !isUuid(id))
            {
                return { kind: "missing" };
            }

            return transaction(async (client) =>
            {
                const current = await one(client, tenantId, id, true);

                if (current === undefined)
                {
                    return { kind: "missing" };
                }

                const tidied = tidyNeeds(needs);

                if (!await needsHere(client, tenantId, current, tidied))
                {
                    return { kind: "invalid" };
                }

                const task: Task = { ...current, needs: tidied, revision: current.revision + 1, updatedAt: now };

                await query(client, "delete from os.task_need where task_id = $1", [id]);
                await query(client, "insert into os.task_need (tenant_id, project_id, task_id, needs_task_id) select $1, $2, $3, unnest($4::uuid[])", [tenantId, task.projectId, id, [...tidied]]);
                await writeTask(client, task);

                return { kind: "set", task, ready: await readyNow(client, task) };
            });
        },
        deleteTask: async (tenantId, id) =>
            isUuid(tenantId) && isUuid(id) && (await rows<{ id: string }>("delete from os.task where tenant_id = $1 and id = $2 returning id", [tenantId, id])).length > 0,
    };
};
