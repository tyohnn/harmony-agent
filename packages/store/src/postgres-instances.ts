import type { DeploymentStatus, DeploymentToolPermissions, AgentInstance, PausedReason, Store } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres DB 의 고용한 에이전트(`os.agent_instance`) 질의. `postgres-store.ts` 가 같은 풀(`postgres-db.ts`)을 넘겨 이 메서드들을 DB 에 펼친다.
 * 고용 · 상태(8단계) · 도구 권한(2026-11-18, `tool_permissions`) · 게시본으로 고용하기와 그 버전 옮기기(2026-11-23, `listing_id`, 마켓은 조직을 가리지 않는 `market_listing_id` 와 심사를 통과한 버전)가 여기 있다. 실행 기록(`os.deployment_run`)은 `20261119008000` 이 지웠다.
 * 스케줄러 · 웹훅 · 앱 이벤트는 프로젝트의 트리거가 갖는다(2026-11-18). 고용한 에이전트의 옛 칸 · 표는 `20261119004000` 이 지웠다.
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. RLS 는 모두 거절이라 누가 무엇을 보는지는 여기서 정한다.
 * ⚠ 고용한 에이전트가 새로 가리키는 환경(고용 · 고침)은 그 테넌트의 보관하지 않은 환경이어야 한다. 조건에 맞지 않으면 행을 쓰지 않는다(13단계).
 */
interface AgentInstanceRow
{
    id: string;
    tenant_id: string;
    agent_id: string | null;
    listing_id: string | null;
    market_listing_id: string | null;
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
    hired_by: string | null;
}

const toAgentInstance = (row: AgentInstanceRow): AgentInstance => ({
    id: row.id,
    tenantId: row.tenant_id,
    ...(row.agent_id === null ? {} : { agentId: row.agent_id }),
    ...(row.listing_id === null ? {} : { listingId: row.listing_id }),
    ...(row.market_listing_id === null ? {} : { marketListingId: row.market_listing_id }),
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
    ...(row.hired_by === null ? {} : { hiredBy: row.hired_by }),
    // ⚠ 정한 것이 없으면 `{}` 이고 칸을 싣지 않는다(메모리 DB 와 같은 읽기)
    ...(Object.keys(row.tool_permissions).length === 0 ? {} : { toolPermissions: row.tool_permissions }),
});

type InstanceMethods = "hire" | "getAgentInstance" | "listAgentInstances" | "updateAgentInstance";

export const postgresInstances = ({ rows }: Database): Pick<Store, InstanceMethods> => ({
    hire: async (tenantId, instance) =>
    {
        const [row] = await rows<AgentInstanceRow>(
            `insert into os.agent_instance (id, tenant_id, agent_id, name, home, memory_store_id, hired_at, agent_version, initial_message, budget_usd, environment_id, hired_by, listing_id, market_listing_id, managed)
             select $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, (select managed from os.agent where tenant_id = $2 and id = $3::uuid)
             where num_nonnulls($3::uuid, $13::uuid, $14::uuid) = 1
               and ($3::uuid is null or exists (select 1 from os.agent where tenant_id = $2 and id = $3))
               and ($13::uuid is null or exists (select 1 from os.agent_listing_version where tenant_id = $2 and listing_id = $13 and version = $8))
               and ($14::uuid is null or exists (select 1 from os.agent_market_version where listing_id = $14 and version = $8 and review = 'approved'))
               and exists (select 1 from os.memory_store where tenant_id = $2 and id = $6)
               and ($11::uuid is null or exists (select 1 from os.environment where tenant_id = $2 and id = $11 and archived_at is null))
             on conflict (tenant_id, managed) where managed is not null and status <> 'archived' do nothing
             returning *`,
            [instance.id, tenantId, instance.agentId ?? null, instance.name, instance.home, instance.memoryStoreId, instance.hiredAt, instance.agentVersion ?? null, instance.initialMessage ?? null, instance.budgetUsd ?? null, instance.environmentId ?? null, instance.hiredBy ?? null, instance.listingId ?? null, instance.marketListingId ?? null],
        );

        if (row !== undefined)
        {
            return toAgentInstance(row);
        }

        // ⚠ 운영이 관리하는 정의의 내부 줄은 조직마다 하나다(agent_instance_managed_unique, 20261124000000). 이미 있어 넣지 않았으면 그 줄을 돌려준다
        const [live] = instance.agentId === undefined ? [] : await rows<AgentInstanceRow>(
            `select i.* from os.agent_instance i join os.agent a on a.tenant_id = i.tenant_id and a.id = $2
             where i.tenant_id = $1 and a.managed is not null and i.managed = a.managed and i.status <> 'archived'`,
            [tenantId, instance.agentId],
        );

        return live === undefined ? undefined : toAgentInstance(live);
    },
    getAgentInstance: async (tenantId, id) =>
    {
        const [row] = await rows<AgentInstanceRow>("select * from os.agent_instance where tenant_id = $1 and id = $2", [tenantId, id]);

        return row === undefined ? undefined : toAgentInstance(row);
    },
    listAgentInstances: async (tenantId, agentId, hiredBy) =>
        (await rows<AgentInstanceRow>(
            "select * from os.agent_instance where tenant_id = $1 and ($2::uuid is null or agent_id = $2) and ($3::text is null or hired_by = $3) order by hired_at",
            [tenantId, agentId ?? null, hiredBy ?? null],
        )).map(toAgentInstance),
    updateAgentInstance: async (tenantId, id, patch, now) =>
    {
        // ⚠ 보관한 고용한 에이전트는 바꾸지 않는다. 고친 행이 없으면 없는 고용한 에이전트인지, 보관한 고용한 에이전트인지, 쓸 수 없는 환경인지 다시 읽어 답을 나눈다
        const [row] = await rows<AgentInstanceRow>(
            `update os.agent_instance set
                 status = coalesce($3, status),
                 status_changed_at = case when $3::text is null then status_changed_at else $4::timestamptz end,
                 paused_reason = case when $5::boolean then $6::jsonb else paused_reason end,
                 environment_id = coalesce($7::uuid, environment_id),
                 tool_permissions = coalesce($8::jsonb, tool_permissions),
                 agent_version = coalesce($9::integer, agent_version)
             where tenant_id = $1 and id = $2 and status <> 'archived'
               and ($7::uuid is null or exists (select 1 from os.environment where tenant_id = $1 and id = $7 and archived_at is null))
               and ($9::integer is null
                    or (listing_id is not null and exists (select 1 from os.agent_listing_version v where v.tenant_id = $1 and v.listing_id = agent_instance.listing_id and v.version = $9))
                    or (market_listing_id is not null and exists (select 1 from os.agent_market_version m where m.listing_id = agent_instance.market_listing_id and m.version = $9 and m.review = 'approved')))
             returning *`,
            [tenantId, id, patch.status ?? null, now, patch.pausedReason !== undefined, patch.pausedReason === undefined || patch.pausedReason === null ? null : JSON.stringify(patch.pausedReason), patch.environmentId ?? null, patch.toolPermissions === undefined ? null : JSON.stringify(patch.toolPermissions), patch.agentVersion ?? null],
        );

        if (row !== undefined)
        {
            return toAgentInstance(row);
        }

        const [kept] = await rows<{ status: DeploymentStatus }>("select status from os.agent_instance where tenant_id = $1 and id = $2", [tenantId, id]);

        return kept?.status === "archived" ? "archived" : undefined;
    },
});
