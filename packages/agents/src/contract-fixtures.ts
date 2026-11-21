import { blankConfig } from "./definition";
import type { Store } from "./store";
import type { AgentActor } from "./roster";

/**
 * DB 계약들이 함께 쓰는 받침. 프로젝트는 늘 코디네이터 에이전트를 두므로, 프로젝트를 만드는 계약은 먼저 그 조직에 에이전트 하나를 고용한다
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

/** 조직에 사람 하나를 세우고 그 번호를 돌려준다. 프로젝트는 만든 사람 없이 만들지 않으므로(2026-11-18) 프로젝트를 만드는 계약이 먼저 세운다 */
export const makerIn = async (store: Store, tenantId: string, name = "만든 이"): Promise<string> =>
    (await store.ensureMember(tenantId, { userId: crypto.randomUUID(), role: "member", name })).userId;

/**
 * 조직에 프로젝트 하나를 세우고 돌려준다. 팀을 걷어(2026-11-20) 채널과 공간이 필요한 계약은 프로젝트를 세운다. 만든 사람과 코디네이터도 함께 세운다.
 * 그 조직에 세울 수 없으면 계약이 실패하도록 빈 번호를 돌려준다
 */
export const projectIn = async (
    store: Store,
    tenantId: string,
    name = "프로젝트",
    extra: { readonly visibility?: "public" | "private" } = {},
): Promise<{ readonly id: string; readonly createdBy: string; readonly coordinator: AgentActor }> =>
{
    const coordinator = await coordinatorIn(store, tenantId, `${name} 코디네이터`);
    const createdBy = await makerIn(store, tenantId, `${name}을 만든 이`);
    const made = await store.createProject(tenantId, { id: crypto.randomUUID(), name, createdAt: "2026-11-06T00:00:00.000Z", createdBy, pinned: false, coordinator, ...extra });

    return { id: made?.id ?? "", createdBy, coordinator };
};
