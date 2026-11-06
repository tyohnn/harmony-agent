import type { DeploymentRun, DeploymentStatus, HookTarget, Instance, PausedReason, RunError, RunSource, RunStatus, RunTrigger } from "@os-playground/agents";
import type { Store } from "@os-playground/ledger";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres 장부의 배포(인스턴스) 질의. `postgres-store.ts` 가 같은 풀(`postgres-db.ts`)을 넘겨 이 메서드들을 장부에 펼친다.
 * 고용 · 상태(8단계) · 실행 기록(앱 이벤트가 깨웠으면 그 앱과 사건, 8b) · 들어오는 웹훅의 비밀이 여기 있다.
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. RLS 는 모두 거절이라 누가 무엇을 보는지는 여기서 정한다.
 * ⚠ 배포가 새로 가리키는 환경(고용 · 고침)은 그 테넌트의 보관하지 않은 환경이어야 한다. 조건에 맞지 않으면 행을 쓰지 않는다(13단계).
 * ⚠ 같은 예약 시각 · 같은 웹훅 사건 번호의 실행은 부분 유일 색인이 한 번만 받는다(`on conflict do nothing`). 깨우는 쪽이 둘이어도
 *    한쪽만 실행을 잡고 세션을 연다.
 */
interface InstanceRow
{
    id: string;
    tenant_id: string;
    agent_id: string;
    agent_version: number | null;
    initial_message: string | null;
    budget_usd: string | null;
    schedule: Instance["schedule"] | null;
    name: string;
    home: string;
    memory_store_id: string;
    hired_at: Date;
    status: DeploymentStatus;
    paused_reason: PausedReason | null;
    status_changed_at: Date | null;
    hook_target: HookTarget;
    environment_id: string | null;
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

const toInstance = (row: InstanceRow): Instance => ({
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
    ...(row.schedule === null ? {} : { schedule: row.schedule }),
    status: row.status,
    ...(row.paused_reason === null ? {} : { pausedReason: row.paused_reason }),
    ...(row.status_changed_at === null ? {} : { statusChangedAt: iso(row.status_changed_at) }),
    hookTarget: row.hook_target,
    ...(row.environment_id === null ? {} : { environmentId: row.environment_id }),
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

type InstanceMethods = "hire" | "getInstance" | "listInstances" | "updateInstance" | "startRun" | "settleRun" | "listRuns" | "setHookSecret" | "getHookSecret";

export const postgresInstances = ({ rows }: Database): Pick<Store, InstanceMethods> => ({
    hire: async (tenantId, instance) =>
    {
        const [row] = await rows<InstanceRow>(
            `insert into agents.instance (id, tenant_id, agent_id, name, home, memory_store_id, hired_at, agent_version, initial_message, budget_usd, schedule, hook_target, environment_id)
             select $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13
             where exists (select 1 from agents.agent where tenant_id = $2 and id = $3) and exists (select 1 from agents.memory_store where tenant_id = $2 and id = $6)
               and ($13::uuid is null or exists (select 1 from agents.environment where tenant_id = $2 and id = $13 and archived_at is null))
             returning *`,
            [instance.id, tenantId, instance.agentId, instance.name, instance.home, instance.memoryStoreId, instance.hiredAt, instance.agentVersion ?? null, instance.initialMessage ?? null, instance.budgetUsd ?? null, instance.schedule === undefined ? null : JSON.stringify(instance.schedule), instance.hookTarget ?? "new_session", instance.environmentId ?? null],
        );

        return row === undefined ? undefined : toInstance(row);
    },
    getInstance: async (tenantId, id) =>
    {
        const [row] = await rows<InstanceRow>("select * from agents.instance where tenant_id = $1 and id = $2", [tenantId, id]);

        return row === undefined ? undefined : toInstance(row);
    },
    listInstances: async (tenantId, agentId) =>
        (await rows<InstanceRow>("select * from agents.instance where tenant_id = $1 and ($2::uuid is null or agent_id = $2) order by hired_at", [tenantId, agentId ?? null])).map(toInstance),
    updateInstance: async (tenantId, id, patch, now) =>
    {
        // ⚠ 보관한 배포는 바꾸지 않는다. 고친 행이 없으면 없는 배포인지, 보관한 배포인지, 쓸 수 없는 환경인지 다시 읽어 답을 나눈다
        const [row] = await rows<InstanceRow>(
            `update agents.instance set
                 status = coalesce($3, status),
                 status_changed_at = case when $3::text is null then status_changed_at else $4::timestamptz end,
                 paused_reason = case when $5::boolean then $6::jsonb else paused_reason end,
                 hook_target = coalesce($7, hook_target),
                 environment_id = coalesce($8::uuid, environment_id)
             where tenant_id = $1 and id = $2 and status <> 'archived'
               and ($8::uuid is null or exists (select 1 from agents.environment where tenant_id = $1 and id = $8 and archived_at is null))
             returning *`,
            [tenantId, id, patch.status ?? null, now, patch.pausedReason !== undefined, patch.pausedReason === undefined || patch.pausedReason === null ? null : JSON.stringify(patch.pausedReason), patch.hookTarget ?? null, patch.environmentId ?? null],
        );

        if (row !== undefined)
        {
            return toInstance(row);
        }

        const [kept] = await rows<{ status: DeploymentStatus }>("select status from agents.instance where tenant_id = $1 and id = $2", [tenantId, id]);

        return kept?.status === "archived" ? "archived" : undefined;
    },

    startRun: async (tenantId, run) =>
    {
        const [row] = await rows<RunRow>(
            `insert into sessions.deployment_run (id, tenant_id, deployment_id, trigger, scheduled_at, event_id, started_at, source)
             select $1, $2, $3, $4, $5, $6, $7, $8 where exists (select 1 from agents.instance where tenant_id = $2 and id = $3)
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
            "update sessions.deployment_run set status = $3, session_id = $4, error = $5, settled_at = $6 where tenant_id = $1 and id = $2 and status = 'started' returning *",
            [tenantId, id, succeeded ? "succeeded" : "failed", succeeded ? outcome.sessionId : null, succeeded ? null : JSON.stringify(outcome.error), now],
        );

        return row === undefined ? undefined : toRun(row);
    },
    listRuns: async (tenantId, deploymentId, limit) =>
        (await rows<RunRow>("select * from sessions.deployment_run where tenant_id = $1 and deployment_id = $2 order by started_at desc, seq desc limit $3", [tenantId, deploymentId, limit ?? null])).map(toRun),
    setHookSecret: async (tenantId, deploymentId, secret, now) =>
        (await rows<{ deployment_id: string }>(
            `insert into agents.deployment_secret (deployment_id, tenant_id, secret, created_at)
             select id, tenant_id, $3, $4 from agents.instance where tenant_id = $1 and id = $2
             on conflict (deployment_id) do update set secret = excluded.secret, created_at = excluded.created_at
             returning deployment_id`,
            [tenantId, deploymentId, secret, now],
        )).length > 0,
    getHookSecret: async (tenantId, deploymentId) =>
        (await rows<{ secret: string }>("select secret from agents.deployment_secret where tenant_id = $1 and deployment_id = $2", [tenantId, deploymentId]))[0]?.secret,
});
