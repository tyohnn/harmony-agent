import { expect, it } from "vitest";

import { blankConfig } from "./definition";
import { harmonyConfig } from "./harmony";
import type { Store } from "./store";

/**
 * DB 계약 가운데 운영이 관리하는 정의(하모니)는 조직마다 하나다(2026-11-24, `supabase/migrations/20261124000000_managed_agent_unique.sql`). `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ 서버가 뜰 때의 맞추기와 사람의 길이 겹쳐 하모니를 함께 고용해도 DB 가 하나만 받고 이긴 쪽의 줄을 돌려준다. 커널은 그 줄을 그대로 쓴다(`harmony.ts`).
 */
const at = "2026-11-24T01:00:00.000Z";

const hireOnce = async (store: Store, tenantId: string): Promise<{ readonly agentId: string; readonly instanceId: string }> =>
{
    const agent = await store.createAgent(tenantId, { id: crypto.randomUUID(), config: harmonyConfig(), now: at });
    const memory = await store.createMemoryStore(tenantId, { id: crypto.randomUUID(), name: "하모니", createdAt: at });
    const id = crypto.randomUUID();
    const instance = await store.hire(tenantId, { id, agentId: agent.id, name: "하모니", home: `/homes/${id}`, memoryStoreId: memory.id, hiredAt: at });

    return { agentId: agent.id, instanceId: instance?.id ?? "" };
};

export const managedAgentContract = (ready: () => Promise<Store>, a: string, b: string): void =>
{
    it("같은 조직에 하모니를 두 번 고용해도 하나만 선다 — 정의도 내부 줄도 이미 있으면 있던 것을 돌려준다", async () =>
    {
        const store = await ready();
        const first = await hireOnce(store, a);
        const second = await hireOnce(store, a);

        expect(first.instanceId).not.toBe("");
        expect(second).toEqual(first);
        expect(await store.listAgents(a)).toHaveLength(1);
        expect(await store.listAgentInstances(a)).toHaveLength(1);
    });

    it("함께 고용해도 하모니는 하나만 선다 — 서버가 뜰 때의 맞추기와 사람의 길이 겹칠 때", async () =>
    {
        const store = await ready();
        const hired = await Promise.all([hireOnce(store, a), hireOnce(store, a), hireOnce(store, a)]);

        expect(new Set(hired.map((each) => each.instanceId)).size).toBe(1);
        expect((await store.listAgentInstances(a)).filter((instance) => instance.status !== "archived")).toHaveLength(1);
    });

    it("보관한 하모니의 내부 줄은 세지 않아 새로 고용할 수 있고, 관리하지 않는 정의는 몇이든 선다", async () =>
    {
        const store = await ready();
        const first = await hireOnce(store, a);

        await store.updateAgentInstance(a, first.instanceId, { status: "archived" }, at);

        const again = await hireOnce(store, a);

        expect(again.agentId).toBe(first.agentId);
        expect(again.instanceId).not.toBe(first.instanceId);

        await store.createAgent(a, { id: crypto.randomUUID(), config: blankConfig("리서처"), now: at });
        await store.createAgent(a, { id: crypto.randomUUID(), config: blankConfig("리서처"), now: at });
        expect(await store.listAgents(a)).toHaveLength(3);
    });

    it("관리 정의라도 다른 조직의 메모리 저장소로 고용하면 undefined 다 — 이미 선 하모니를 돌려주는 것은 전제를 지나 부딪혔을 때뿐이다", async () =>
    {
        const store = await ready();
        const first = await hireOnce(store, a);
        const theirs = await store.createMemoryStore(b, { id: crypto.randomUUID(), name: "이웃의 기억", createdAt: at });
        const id = crypto.randomUUID();

        expect(await store.hire(a, { id, agentId: first.agentId, name: "하모니", home: `/homes/${id}`, memoryStoreId: theirs.id, hiredAt: at })).toBeUndefined();
        expect((await store.listAgentInstances(a)).map((instance) => instance.id)).toEqual([first.instanceId]);
    });

    it("두 조직: DefinitionStore.createAgent · DeploymentStore.hire 의 하모니는 조직마다 하나라 다른 조직의 하모니가 있어도 제 하모니가 선다", async () =>
    {
        const store = await ready();
        const inA = await hireOnce(store, a);
        const inB = await hireOnce(store, b);

        expect(inB.agentId).not.toBe(inA.agentId);
        expect(inB.instanceId).not.toBe(inA.instanceId);
        expect(await store.getAgentInstance(b, inA.instanceId)).toBeUndefined();
    });
};
