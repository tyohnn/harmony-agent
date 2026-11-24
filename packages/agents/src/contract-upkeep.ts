import { expect, it } from "vitest";

import { blankConfig } from "./definition";
import { coordinatorIn, makerIn } from "./contract-fixtures";
import { harmonyConfig } from "./harmony";
import type { Store } from "./store";
import type { UpkeepStore } from "./store-upkeep";
import type { AgentActor } from "./roster";

/**
 * DB 계약 가운데 서버가 뜰 때의 맞추기 재료(2026-11-24, `store-upkeep.ts`). `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ DB 는 사실만 싣는다. 맞출지는 도메인의 `upkeepDue` 가 정한다. 계약의 DB 에는 다른 계약이 세운 조직도 있어 두 조직(a · b)의 줄만 본다.
 */
const at = "2026-11-24T01:00:00.000Z";

const hireHarmony = async (store: Store, tenantId: string, system: string): Promise<AgentActor> =>
{
    const definition = await store.createAgent(tenantId, { id: crypto.randomUUID(), config: { ...harmonyConfig(), system }, now: at });
    const memory = await store.createMemoryStore(tenantId, { id: crypto.randomUUID(), name: "하모니", createdAt: at });
    const instance = await store.hire(tenantId, { id: crypto.randomUUID(), agentId: definition.id, name: "하모니", home: "/homes/하모니", memoryStoreId: memory.id, hiredAt: at });

    return { type: "instance", instanceId: instance?.id ?? "" };
};

const settle = async (store: Store, tenantId: string, userId: string, harmony: AgentActor): Promise<void> =>
{
    const project = await store.ensureDefaultProject(tenantId, { id: crypto.randomUUID(), name: "기본 프로젝트", createdAt: at, createdBy: userId, pinned: true, coordinator: harmony, visibility: "private" });

    await store.ensureSpace(tenantId, { id: crypto.randomUUID(), scope: { kind: "project", projectId: project?.id ?? "" }, createdAt: at });
    await store.inviteToProject(tenantId, project?.id ?? "", { type: "user", userId }, at);
};

const upkeepOf = async (store: UpkeepStore, tenantId: string) => (await store.listTenantUpkeep()).find((upkeep) => upkeep.tenantId === tenantId);

export const upkeepContract = (ready: () => Promise<Store & UpkeepStore>, a: string, b: string): void =>
{
    it("맞추기 재료는 하모니의 내부 줄과 지금 지침, 하모니가 맡지 않은 프로젝트 수, 기본 프로젝트 · 그 초대 · 그 공간이 덜 선 구성원을 싣는다", async () =>
    {
        const store = await ready();
        const me = await makerIn(store, a, "나");
        const peer = await makerIn(store, a, "동료");

        // 하모니가 없으면 줄이 없고 프로젝트는 모두 하모니가 맡지 않은 것이다
        const other = await coordinatorIn(store, a, "다른 코디네이터");

        await store.createProject(a, { id: crypto.randomUUID(), name: "옛 프로젝트", createdAt: at, createdBy: me, pinned: false, coordinator: other });

        const before = await upkeepOf(store, a);

        expect(before?.harmony).toBeUndefined();
        expect(before?.strayProjects).toBeGreaterThanOrEqual(1);

        const harmony = await hireHarmony(store, a, "지침");

        await settle(store, a, me, harmony);

        const after = await upkeepOf(store, a);

        expect(after?.harmony).toEqual({ instanceId: harmony.type === "instance" ? harmony.instanceId : "", system: "지침" });
        expect(after?.unsettledMembers).toContain(peer);
        expect(after?.unsettledMembers).not.toContain(me);

        // 하모니의 지침은 지금 버전의 것이다
        const agentId = (await store.listAgents(a)).find((agent) => agent.config.name === "하모니")?.id ?? "";

        await store.updateAgent(a, agentId, { ...harmonyConfig(), system: "새 지침" }, at);
        expect((await upkeepOf(store, a))?.harmony?.system).toBe("새 지침");
    });

    it("뺀 사람은 덜 선 구성원으로 싣지 않고, 하모니가 맡는 프로젝트는 세지 않는다", async () =>
    {
        const store = await ready();
        const harmony = await hireHarmony(store, a, "지침");
        const left = await makerIn(store, a, "나간 사람");
        const stays = await makerIn(store, a, "남은 사람");
        const strays = (await upkeepOf(store, a))?.strayProjects ?? 0;

        await settle(store, a, stays, harmony);
        await store.removeMember(a, left, at);

        const upkeep = await upkeepOf(store, a);

        expect(upkeep?.unsettledMembers).not.toContain(left);
        expect(upkeep?.unsettledMembers).not.toContain(stays);
        expect(upkeep?.strayProjects).toBe(strays);
    });

    it("두 조직: UpkeepStore.listTenantUpkeep 는 조직마다 한 줄이고 남의 조직의 사람 · 하모니 · 프로젝트를 섞지 않는다", async () =>
    {
        const store = await ready();
        const harmonyA = await hireHarmony(store, a, "지침");
        const inB = await makerIn(store, b, "이웃");

        await settle(store, a, await makerIn(store, a, "나"), harmonyA);
        await store.createAgent(b, { id: crypto.randomUUID(), config: blankConfig("이웃의 에이전트"), now: at });

        const rows = await store.listTenantUpkeep();
        const ofB = rows.find((upkeep) => upkeep.tenantId === b);

        expect(rows.filter((upkeep) => upkeep.tenantId === a)).toHaveLength(1);
        expect(ofB?.harmony?.instanceId).not.toBe(harmonyA.type === "instance" ? harmonyA.instanceId : "");
        expect(ofB?.unsettledMembers).toContain(inB);
        expect(rows.find((upkeep) => upkeep.tenantId === a)?.unsettledMembers).not.toContain(inB);
    });
};
