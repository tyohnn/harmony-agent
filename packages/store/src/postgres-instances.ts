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

/**
 * 고용의 전제(`DeploymentStore.hire` 의 「아니면 undefined」). 정의 · 게시본 · 마켓 게시본 가운데 하나를 가리키고 그것이 그 조직에 있으며, 메모리 저장소가 그 조직의 것이고,
 * 환경을 적었으면 그 조직의 보관하지 않은 환경이다. 넣기와, 넣지 않았을 때 충돌인지 가리는 다시 읽기가 함께 쓴다. `at` 은 칸 이름을 그 질의의 자리표로 옮긴다
 */
type HireSlot = "tenant" | "agent" | "memory" | "version" | "environment" | "listing" | "market";

const hireAllowed = (at: Record<HireSlot, string>): string =>
    `num_nonnulls(${at.agent}::uuid, ${at.listing}::uuid, ${at.market}::uuid) = 1
               and (${at.agent}::uuid is null or exists (select 1 from os.agent where tenant_id = ${at.tenant} and id = ${at.agent}::uuid))
               and (${at.listing}::uuid is null or exists (select 1 from os.agent_listing_version where tenant_id = ${at.tenant} and listing_id = ${at.listing}::uuid and version = ${at.version}::integer))
               and (${at.market}::uuid is null or exists (select 1 from os.agent_market_version where listing_id = ${at.market}::uuid and version = ${at.version}::integer and review = 'approved'))
               and exists (select 1 from os.memory_store where tenant_id = ${at.tenant} and id = ${at.memory}::uuid)
               and (${at.environment}::uuid is null or exists (select 1 from os.environment where tenant_id = ${at.tenant} and id = ${at.environment}::uuid and archived_at is null))`;

/** 넣기의 자리표(`$1`…`$14` 가운데 전제가 쓰는 것) */
const INSERT_SLOTS: Record<HireSlot, string> = { tenant: "$2", agent: "$3", memory: "$6", version: "$8", environment: "$11", listing: "$13", market: "$14" };

/** 다시 읽기의 자리표. 값은 이 차례로 넘긴다: 조직 · 정의 · 메모리 저장소 · 버전 · 환경 · 게시본 · 마켓 게시본 */
const RECHECK_SLOTS: Record<HireSlot, string> = { tenant: "$1", agent: "$2", memory: "$3", version: "$4", environment: "$5", listing: "$6", market: "$7" };

type InstanceMethods = "hire" | "getAgentInstance" | "listAgentInstances" | "updateAgentInstance";

export const postgresInstances = ({ rows }: Database): Pick<Store, InstanceMethods> => ({
    hire: async (tenantId, instance) =>
    {
        const values = [instance.id, tenantId, instance.agentId ?? null, instance.name, instance.home, instance.memoryStoreId, instance.hiredAt, instance.agentVersion ?? null, instance.initialMessage ?? null, instance.budgetUsd ?? null, instance.environmentId ?? null, instance.hiredBy ?? null, instance.listingId ?? null, instance.marketListingId ?? null];
        const [row] = await rows<AgentInstanceRow>(
            `insert into os.agent_instance (id, tenant_id, agent_id, name, home, memory_store_id, hired_at, agent_version, initial_message, budget_usd, environment_id, hired_by, listing_id, market_listing_id, managed)
             select $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, (select managed from os.agent where tenant_id = $2 and id = $3::uuid)
             where ${hireAllowed(INSERT_SLOTS)}
             on conflict (tenant_id, managed) where managed is not null and status <> 'archived' do nothing
             returning *`,
            values,
        );

        if (row !== undefined)
        {
            return toAgentInstance(row);
        }

        // ⚠ 운영이 관리하는 정의의 내부 줄은 조직마다 하나다(agent_instance_managed_unique, 20261124000000). 전제(정의 · 메모리 저장소 · 환경)를 지났는데
        //    넣지 않았으면 유일 색인과 부딪힌 것이라 이긴 쪽의 줄을 돌려준다. 전제에 걸려 넣지 않았으면 관리 정의라도 `undefined` 다(메모리 DB 와 같다)
        const [live] = instance.agentId === undefined ? [] : await rows<AgentInstanceRow>(
            `select i.* from os.agent_instance i join os.agent a on a.tenant_id = i.tenant_id and a.id = $2::uuid
             where i.tenant_id = $1 and a.managed is not null and i.managed = a.managed and i.status <> 'archived'
               and ${hireAllowed(RECHECK_SLOTS)}`,
            [tenantId, instance.agentId, instance.memoryStoreId, instance.agentVersion ?? null, instance.environmentId ?? null, instance.listingId ?? null, instance.marketListingId ?? null],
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
