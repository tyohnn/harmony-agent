import type { Instance, Store } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres 장부의 배포(인스턴스) 질의. `postgres-store.ts` 가 같은 풀(`postgres-db.ts`)을 넘겨 이 메서드들을 장부에 펼친다.
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. RLS 는 모두 거절이라 누가 무엇을 보는지는 여기서 정한다.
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
});

export const postgresInstances = ({ rows }: Database): Pick<Store, "hire" | "getInstance" | "listInstances"> => ({
    hire: async (tenantId, instance) =>
    {
        const [row] = await rows<InstanceRow>(
            `insert into os.instance (id, tenant_id, agent_id, name, home, memory_store_id, hired_at, agent_version, initial_message, budget_usd, schedule)
             select $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11
             where exists (select 1 from os.agent where tenant_id = $2 and id = $3) and exists (select 1 from os.memory_store where tenant_id = $2 and id = $6)
             returning *`,
            [instance.id, tenantId, instance.agentId, instance.name, instance.home, instance.memoryStoreId, instance.hiredAt, instance.agentVersion ?? null, instance.initialMessage ?? null, instance.budgetUsd ?? null, instance.schedule === undefined ? null : JSON.stringify(instance.schedule)],
        );

        return row === undefined ? undefined : toInstance(row);
    },
    getInstance: async (tenantId, id) =>
    {
        const [row] = await rows<InstanceRow>("select * from os.instance where tenant_id = $1 and id = $2", [tenantId, id]);

        return row === undefined ? undefined : toInstance(row);
    },
    listInstances: async (tenantId, agentId) =>
        (await rows<InstanceRow>("select * from os.instance where tenant_id = $1 and ($2::uuid is null or agent_id = $2) order by hired_at", [tenantId, agentId ?? null])).map(toInstance),
});
