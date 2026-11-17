import { blankConfig } from "./definition";
import type { Store } from "./store";
import type { AgentActor } from "./team";

/**
 * DB 계약들이 함께 쓰는 공용 헬퍼. 프로젝트는 항상 코디네이터 에이전트를 두므로, 프로젝트를 만드는 계약은 먼저 그 조직에 에이전트 하나를 고용한다
 * (`docs/decisions/2026-11-06-프로젝트의-코디네이터는-에이전트만-맡는다.md`).
 */
export const coordinatorIn = async (store: Store, tenantId: string, name = "코디네이터"): Promise<AgentActor> =>
{
    const at = "2026-11-06T00:00:00.000Z";
    const definition = await store.createAgent(tenantId, { id: crypto.randomUUID(), config: blankConfig(name), now: at });
    const memory = await store.createMemoryStore(tenantId, { id: crypto.randomUUID(), name, createdAt: at });
    const instance = await store.hire(tenantId, { id: crypto.randomUUID(), agentId: definition.id, name, home: `/homes/${name}`, memoryStoreId: memory.id, hiredAt: at });

    // ⚠ 고용하지 못하면 빈 번호가 되고, 그 번호로 만드는 프로젝트를 DB 가 거절해 계약이 실패한다
    return { type: "instance", instanceId: instance?.id ?? "" };
};
