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

    it("빠졌다 다시 들어와 초대가 걷힌 사람, 초대 없이 구성원으로만 선 사람, 기본 프로젝트의 공간이 없는 사람은 덜 선 구성원이다", async () =>
    {
        const store = await ready();
        const harmony = await hireHarmony(store, a, "지침");
        const rejoined = await makerIn(store, a, "다시 온 사람");
        const bare = await makerIn(store, a, "초대 없이 선 사람");
        const spaceless = await makerIn(store, a, "공간 없는 사람");

        await settle(store, a, rejoined, harmony);
        await store.removeMember(a, rejoined, at);
        await store.ensureMember(a, { userId: rejoined, role: "member", name: "다시 온 사람" });

        const project = await store.ensureDefaultProject(a, { id: crypto.randomUUID(), name: "기본 프로젝트", createdAt: at, createdBy: spaceless, pinned: true, coordinator: harmony, visibility: "private" });

        await store.inviteToProject(a, project?.id ?? "", { type: "user", userId: spaceless }, at);

        const unsettled = (await upkeepOf(store, a))?.unsettledMembers ?? [];

        expect(unsettled).toEqual(expect.arrayContaining([rejoined, bare, spaceless]));

        // 다시 맞추면 그 사람의 기본 프로젝트 하나가 그대로 쓰여 덜 선 구성원에서 빠진다
        await settle(store, a, rejoined, harmony);
        expect((await upkeepOf(store, a))?.unsettledMembers).not.toContain(rejoined);
    });

    it("기본 프로젝트를 지우거나 보관하는 포트는 없다. 남의 기본 프로젝트에 초대된 것이나 보통 프로젝트는 그 사람의 기본 프로젝트로 세지 않는다", async () =>
    {
        const store = await ready();
        const harmony = await hireHarmony(store, a, "지침");
        const owner = await makerIn(store, a, "주인");
        const guest = await makerIn(store, a, "손님");

        await settle(store, a, owner, harmony);

        const theirs = (await store.listProjects(a)).find((project) => project.isDefault === true && project.createdBy === owner);
        const plain = await store.createProject(a, { id: crypto.randomUUID(), name: "보통 프로젝트", createdAt: at, createdBy: guest, pinned: false, coordinator: harmony });

        await store.inviteToProject(a, theirs?.id ?? "", { type: "user", userId: guest }, at);
        await store.ensureSpace(a, { id: crypto.randomUUID(), scope: { kind: "project", projectId: plain?.id ?? "" }, createdAt: at });

        expect(store).not.toHaveProperty("deleteProject");
        expect(store).not.toHaveProperty("archiveProject");
        expect((await upkeepOf(store, a))?.unsettledMembers).toEqual([guest]);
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
