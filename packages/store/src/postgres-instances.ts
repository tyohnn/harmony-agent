import type { DeploymentRun, DeploymentStatus, DeploymentToolPermissions, AgentInstance, PausedReason, RunError, RunSource, RunStatus, RunTrigger, Store } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres DB 의 배포된 에이전트(`os.agent_instance`) 질의. `postgres-store.ts` 가 같은 풀(`postgres-db.ts`)을 넘겨 이 메서드들을 DB 에 펼친다.
 * 고용 · 상태(8단계) · 도구 권한(2026-11-18, `tool_permissions`) · 실행 기록(앱 이벤트가 실행했으면 그 앱과 이벤트, 8b)이 여기 있다.
 * 스케줄러 · 웹훅 · 앱 이벤트는 프로젝트의 트리거가 갖는다(2026-11-18). 배포된 에이전트의 옛 칸 · 표는 `20261118004000` 이 지웠다.
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. RLS 는 모두 거절이라 누가 무엇을 보는지는 여기서 정한다.
 * ⚠ 배포된 에이전트가 새로 가리키는 환경(고용 · 고침)은 그 테넌트의 보관하지 않은 환경이어야 한다. 조건에 맞지 않으면 행을 쓰지 않는다(13단계).
 * ⚠ 같은 예약 시각 · 같은 웹훅 이벤트 번호의 실행은 부분 유일 색인이 한 번만 받는다(`on conflict do nothing`). 실행하는 쪽이 둘이어도
 *    한쪽만 실행을 잡고 세션을 연다.
 */
interface AgentInstanceRow
{
    id: string;
    tenant_id: string;
    agent_id: string;
    agent_version: number | null;
    initial_message: string | null;
    budget_usd: string | null;
    name: string;
    home: string;
    memory_store_id: string;
    hired_at: Date;
    status: DeploymentStatus;
    paused_reason: PausedReason | null;
    status_changed_at: Date | null;
    environment_id: string | null;
    tool_permissions: DeploymentToolPermissions;
}

interface RunRow
{
    id: string;
    tenant_id: string;
    deployment_id: string;
    trigger: RunTrigger;
    scheduled_at: Date | null;
    event_id: string | null;
    source: RunSource | null;
    status: RunStatus;
    session_id: string | null;
    error: RunError | null;
    started_at: Date;
    settled_at: Date | null;
}

const toAgentInstance = (row: AgentInstanceRow): AgentInstance => ({
    id: row.id,
    tenantId: row.tenant_id,
    agentId: row.agent_id,
    name: row.name,
    home: row.home,
    memoryStoreId: row.memory_store_id,
    hiredAt: iso(row.hired_at),
    ...(row.agent_version === null ? {} : { agentVersion: row.agent_version }),
    ...(row.initial_message === null ? {} : { initialMessage: row.initial_message }),
    // ⚠ numeric 은 글로 온다. 돈은 소수 넷째 자리까지 둔다
    ...(row.budget_usd === null ? {} : { budgetUsd: Number(row.budget_usd) }),
    status: row.status,
    ...(row.paused_reason === null ? {} : { pausedReason: row.paused_reason }),
    ...(row.status_changed_at === null ? {} : { statusChangedAt: iso(row.status_changed_at) }),
    ...(row.environment_id === null ? {} : { environmentId: row.environment_id }),
    // ⚠ 정한 것이 없으면 `{}` 이고 칸을 싣지 않는다(메모리 DB 와 같은 읽기)
    ...(Object.keys(row.tool_permissions).length === 0 ? {} : { toolPermissions: row.tool_permissions }),
});

const toRun = (row: RunRow): DeploymentRun => ({
    id: row.id,
    tenantId: row.tenant_id,
    deploymentId: row.deployment_id,
    trigger: row.trigger,
    status: row.status,
    startedAt: iso(row.started_at),
    ...(row.scheduled_at === null ? {} : { scheduledAt: iso(row.scheduled_at) }),
    ...(row.event_id === null ? {} : { eventId: row.event_id }),
    ...(row.source === null ? {} : { source: row.source }),
    ...(row.session_id === null ? {} : { sessionId: row.session_id }),
    ...(row.error === null ? {} : { error: row.error }),
    ...(row.settled_at === null ? {} : { settledAt: iso(row.settled_at) }),
});

type InstanceMethods = "hire" | "getAgentInstance" | "listAgentInstances" | "updateAgentInstance" | "startRun" | "settleRun" | "listRuns";

export const postgresInstances = ({ rows }: Database): Pick<Store, InstanceMethods> => ({
    hire: async (tenantId, instance) =>
    {
        const [row] = await rows<AgentInstanceRow>(
            `insert into os.agent_instance (id, tenant_id, agent_id, name, home, memory_store_id, hired_at, agent_version, initial_message, budget_usd, environment_id)
             select $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11
             where exists (select 1 from os.agent where tenant_id = $2 and id = $3) and exists (select 1 from os.memory_store where tenant_id = $2 and id = $6)
               and ($11::uuid is null or exists (select 1 from os.environment where tenant_id = $2 and id = $11 and archived_at is null))
             returning *`,
            [instance.id, tenantId, instance.agentId, instance.name, instance.home, instance.memoryStoreId, instance.hiredAt, instance.agentVersion ?? null, instance.initialMessage ?? null, instance.budgetUsd ?? null, instance.environmentId ?? null],
        );

        return row === undefined ? undefined : toAgentInstance(row);
    },
    getAgentInstance: async (tenantId, id) =>
    {
        const [row] = await rows<AgentInstanceRow>("select * from os.agent_instance where tenant_id = $1 and id = $2", [tenantId, id]);

        return row === undefined ? undefined : toAgentInstance(row);
    },
    listAgentInstances: async (tenantId, agentId) =>
        (await rows<AgentInstanceRow>("select * from os.agent_instance where tenant_id = $1 and ($2::uuid is null or agent_id = $2) order by hired_at", [tenantId, agentId ?? null])).map(toAgentInstance),
    updateAgentInstance: async (tenantId, id, patch, now) =>
    {
        // ⚠ 보관한 배포된 에이전트는 바꾸지 않는다. 고친 행이 없으면 없는 배포된 에이전트인지, 보관한 배포된 에이전트인지, 쓸 수 없는 환경인지 다시 읽어 답을 나눈다
        const [row] = await rows<AgentInstanceRow>(
            `update os.agent_instance set
                 status = coalesce($3, status),
                 status_changed_at = case when $3::text is null then status_changed_at else $4::timestamptz end,
                 paused_reason = case when $5::boolean then $6::jsonb else paused_reason end,
                 environment_id = coalesce($7::uuid, environment_id),
                 tool_permissions = coalesce($8::jsonb, tool_permissions)
             where tenant_id = $1 and id = $2 and status <> 'archived'
               and ($7::uuid is null or exists (select 1 from os.environment where tenant_id = $1 and id = $7 and archived_at is null))
             returning *`,
            [tenantId, id, patch.status ?? null, now, patch.pausedReason !== undefined, patch.pausedReason === undefined || patch.pausedReason === null ? null : JSON.stringify(patch.pausedReason), patch.environmentId ?? null, patch.toolPermissions === undefined ? null : JSON.stringify(patch.toolPermissions)],
        );

        if (row !== undefined)
        {
            return toAgentInstance(row);
        }

        const [kept] = await rows<{ status: DeploymentStatus }>("select status from os.agent_instance where tenant_id = $1 and id = $2", [tenantId, id]);

        return kept?.status === "archived" ? "archived" : undefined;
    },

    startRun: async (tenantId, run) =>
    {
        const [row] = await rows<RunRow>(
            `insert into os.deployment_run (id, tenant_id, deployment_id, trigger, scheduled_at, event_id, started_at, source)
             select $1, $2, $3, $4, $5, $6, $7, $8 where exists (select 1 from os.agent_instance where tenant_id = $2 and id = $3)
             on conflict do nothing
             returning *`,
            [run.id, tenantId, run.deploymentId, run.trigger, run.scheduledAt ?? null, run.eventId ?? null, run.startedAt, run.source === undefined ? null : JSON.stringify(run.source)],
        );

        return row === undefined ? undefined : toRun(row);
    },
    settleRun: async (tenantId, id, outcome, now) =>
    {
        const succeeded = "sessionId" in outcome;
        const [row] = await rows<RunRow>(
            "update os.deployment_run set status = $3, session_id = $4, error = $5, settled_at = $6 where tenant_id = $1 and id = $2 and status = 'started' returning *",
            [tenantId, id, succeeded ? "succeeded" : "failed", succeeded ? outcome.sessionId : null, succeeded ? null : JSON.stringify(outcome.error), now],
        );

        return row === undefined ? undefined : toRun(row);
    },
    listRuns: async (tenantId, deploymentId, limit) =>
        (await rows<RunRow>("select * from os.deployment_run where tenant_id = $1 and deployment_id = $2 order by started_at desc, seq desc limit $3", [tenantId, deploymentId, limit ?? null])).map(toRun),
});
