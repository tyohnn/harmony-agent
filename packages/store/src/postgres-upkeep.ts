import { HARMONY, MANAGED_KEY, type Store, type TenantUpkeep } from "@os-playground/agents";

import type { Database } from "./postgres-db";

export type UpkeepLedger = Pick<Store, "listTenantUpkeep">;

interface UpkeepRow
{
    tenant_id: string;
    harmony_instance_id: string | null;
    harmony_system: string | null;
    stray_projects: number;
    unsettled_members: Array<string>;
}

/**
 * 서버가 뜰 때의 맞추기 재료(2026-11-24, `@os-playground/agents` 의 `store-upkeep.ts`). 조직이 몇이든 질의 하나다.
 *
 * ⚠ 하모니를 찾는 차례는 메모리 구현(`tenantUpkeepOf`)과 커널의 `harmonyOf` 와 같다: 관리 표시가 하모니인 보관하지 않은 정의 가운데 먼저 만든 것,
 *    그 정의의 보관하지 않은 내부 줄 가운데 먼저 고용한 것. 지침은 정의의 지금 버전의 것이다.
 * ⚠ 기본 프로젝트가 「선」 구성원은 기본 프로젝트가 있고 그 사람이 초대되어 있으며 그 프로젝트의 공간이 있는 사람이다. 커널의 `ensureDefaultProject` 가 세우는 셋과 짝이다.
 */
const UPKEEP_QUERY = `
    with harmony as (
        select distinct on (a.tenant_id) a.tenant_id, i.id as instance_id, coalesce(v.config->>'system', '') as system
        from os.agent a
        join os.agent_version v on v.agent_id = a.id and v.version = a.version
        join lateral (
            select id from os.agent_instance
            where tenant_id = a.tenant_id and agent_id = a.id and status <> 'archived'
            order by hired_at limit 1
        ) i on true
        where not a.archived and v.config->'metadata'->>$1 = $2
        order by a.tenant_id, a.created_at
    )
    select t.id as tenant_id,
           h.instance_id as harmony_instance_id,
           h.system as harmony_system,
           (select count(*)::int from os.project p
             where p.tenant_id = t.id and p.coordinator_agent_instance_id is distinct from h.instance_id) as stray_projects,
           coalesce((select array_agg(m.user_id::text order by m.user_id) from os.member m
             where m.tenant_id = t.id and m.removed_at is null
               and not exists (
                   select 1 from os.project p
                   join os.project_invitee pi on pi.project_id = p.id and pi.user_id = m.user_id
                   join os.drive_space s on s.tenant_id = p.tenant_id and s.kind = 'project' and s.project_id = p.id
                   where p.tenant_id = t.id and p.is_default and p.created_by = m.user_id)), '{}') as unsettled_members
    from os.tenant t
    left join harmony h on h.tenant_id = t.id
    order by t.id`;

export const postgresUpkeep = ({ rows }: Database): UpkeepLedger => ({
    listTenantUpkeep: async () =>
        (await rows<UpkeepRow>(UPKEEP_QUERY, [MANAGED_KEY, HARMONY])).map((row): TenantUpkeep => ({
            tenantId: row.tenant_id,
            ...(row.harmony_instance_id === null ? {} : { harmony: { instanceId: row.harmony_instance_id, system: row.harmony_system ?? "" } }),
            strayProjects: row.stray_projects,
            unsettledMembers: row.unsettled_members,
        })),
});
