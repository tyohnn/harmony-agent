import type { SessionRecord, Store } from "@os-playground/agents";
import type { RecordingHeader } from "@os-playground/session";

import { actorValues, IN_TENANT, iso, toActor, type Database } from "./postgres-db";

/**
 * Postgres DB 의 세션 줄(`os.session`)과, 세션이 드는 작업과 끝남(2026-12-09, `20261209000000_session_task_closure.sql`).
 *
 * ⚠ 한 작업에 같은 에이전트의 세션은 하나다(부분 유일 색인 `session_task_agent_instance`, INV-AGENT-02). 함께 묶으려 해 색인에 걸리면(23505) `taken` 이다.
 * ⚠ 다른 테넌트의 세션 · 작업이나 조직 밖의 끝낸 이는 외래 키가 막기 전에 질의의 조건으로 먼저 걸러 없는 것으로 답한다.
 */
export interface SessionRow
{
    id: string;
    tenant_id: string;
    header: RecordingHeader;
    title: string | null;
    archived: boolean;
    pinned: boolean;
    project_id: string | null;
    agent_instance_id: string | null;
    agent_id: string | null;
    agent_version: number | null;
    thread_id: string | null;
    task_id: string | null;
    environment_id: string | null;
    opened_by: string | null;
    closed_at: Date | null;
    closed_by_user_id: string | null;
    closed_by_agent_instance_id: string | null;
    closed_result: string | null;
    created_at: Date;
    updated_at: Date;
}

const closureOf = (row: SessionRow): Pick<SessionRecord, "closure"> =>
{
    if (row.closed_at === null)
    {
        return {};
    }

    const by = row.closed_by_user_id === null && row.closed_by_agent_instance_id === null
        ? {}
        : { by: toActor({ user_id: row.closed_by_user_id, agent_instance_id: row.closed_by_agent_instance_id }) };

    return { closure: { at: iso(row.closed_at), ...by, result: row.closed_result ?? "" } };
};

export const toSession = (row: SessionRow): SessionRecord => ({
    id: row.id,
    tenantId: row.tenant_id,
    header: row.header,
    archived: row.archived,
    pinned: row.pinned,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    ...(row.title === null ? {} : { title: row.title }),
    ...(row.project_id === null ? {} : { projectId: row.project_id }),
    ...(row.agent_instance_id === null ? {} : { instanceId: row.agent_instance_id }),
    ...(row.agent_id === null ? {} : { agentId: row.agent_id }),
    ...(row.agent_version === null ? {} : { agentVersion: row.agent_version }),
    ...(row.thread_id === null ? {} : { threadId: row.thread_id }),
    ...(row.task_id === null ? {} : { taskId: row.task_id }),
    ...(row.environment_id === null ? {} : { environmentId: row.environment_id }),
    ...(row.opened_by === null ? {} : { openedBy: row.opened_by }),
    ...closureOf(row),
});

const uniqueViolation = (error: unknown): boolean => typeof error === "object" && error !== null && "code" in error && error.code === "23505";

/** 그 작업이 그 세션의 조직 · 프로젝트의 것인지 묻는 조건. `$1` 이 테넌트, `$3` 이 작업이다 */
const TASK_FITS = "exists (select 1 from os.task t where t.tenant_id = $1 and t.id = $3::uuid and t.project_id = s.project_id)";

export type SessionWorkLedger = Pick<Store, "closeSession" | "reopenSession" | "setSessionTask">;

export const postgresSessionWork = ({ rows }: Database): SessionWorkLedger => ({
    closeSession: async (tenantId, id, closure) =>
    {
        const [userId, instanceId] = actorValues(closure.by);
        const [row] = await rows<SessionRow>(
            `update os.session set closed_at = $3, closed_by_user_id = $4, closed_by_agent_instance_id = $5, closed_result = $6
             where tenant_id = $1 and id = $2 and ${IN_TENANT("$4", "$5")}
             returning *`,
            [tenantId, id, closure.at, userId, instanceId, closure.result],
        );

        return row === undefined ? undefined : toSession(row);
    },
    reopenSession: async (tenantId, id) =>
        (await rows<{ id: string }>(
            `update os.session set closed_at = null, closed_by_user_id = null, closed_by_agent_instance_id = null, closed_result = null
             where tenant_id = $1 and id = $2 and closed_at is not null
             returning id`,
            [tenantId, id],
        )).length > 0,
    setSessionTask: async (tenantId, id, taskId) =>
    {
        try
        {
            const set = await rows<{ id: string }>(
                `update os.session s set task_id = $3
                 where s.tenant_id = $1 and s.id = $2 and s.task_id is null and ${TASK_FITS}
                 returning s.id`,
                [tenantId, id, taskId],
            );

            if (set.length > 0)
            {
                return "set";
            }
        }
        catch (error)
        {
            if (uniqueViolation(error))
            {
                return "taken";
            }

            throw error;
        }

        const [found] = await rows<{ fits: boolean }>(`select ${TASK_FITS} as fits from os.session s where s.tenant_id = $1 and s.id = $2`, [tenantId, id, taskId]);

        return found?.fits === true ? "taken" : "missing";
    },
});
