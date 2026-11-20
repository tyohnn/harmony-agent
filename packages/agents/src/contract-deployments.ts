import { expect, it } from "vitest";

import { blankConfig } from "./definition";
import type { Store } from "./store";

/**
 * DB 계약 가운데 고용한 에이전트의 실행하기(8단계). `storeContract` 가 같은 묶음 안에서 호출한다.
 */
const id = (): string => crypto.randomUUID();

/** 정의와 고용한 에이전트의 주인 둘(2026-11-20). 정의는 만든 사람의, 고용한 에이전트는 고용한 사람의 것이다 */
const ME = "00000000-0000-4000-8000-000000000101";
const OTHER = "00000000-0000-4000-8000-000000000102";

/** 그 사람이 만든 정의와 그 정의로 그 사람이 고용한 에이전트 */
const ownedPair = async (store: Store, tenantId: string, owner: string, name: string): Promise<{ readonly agentId: string; readonly instanceId: string }> =>
{
    const agent = await store.createAgent(tenantId, { id: id(), config: blankConfig(name), now: "2026-11-05T00:00:00.000Z", createdBy: owner });
    const memory = await store.createMemoryStore(tenantId, { id: id(), name, createdAt: "2026-11-05T00:00:00.000Z" });
    const hired = await store.hire(tenantId, { id: id(), agentId: agent.id, name, home: `/homes/${name}`, memoryStoreId: memory.id, hiredAt: "2026-11-05T00:00:00.000Z", hiredBy: owner });

    return { agentId: agent.id, instanceId: hired?.id ?? "" };
};

/** 고용한 에이전트 하나를 고용하고 그 번호를 돌려준다. 에이전트 정의와 메모리 저장소를 함께 세운다 */
const hireOne = async (store: Store, tenantId: string, name = "실행하기"): Promise<{ readonly id: string }> =>
{
    const agent = await store.createAgent(tenantId, { id: id(), config: blankConfig(name), now: "2026-11-05T00:00:00.000Z" });
    const memory = await store.createMemoryStore(tenantId, { id: id(), name, createdAt: "2026-11-05T00:00:00.000Z" });
    const hired = await store.hire(tenantId, { id: id(), agentId: agent.id, name, home: `/homes/${name}`, memoryStoreId: memory.id, hiredAt: "2026-11-05T00:00:00.000Z" });

    expect(hired).toBeDefined();

    return { id: hired?.id ?? "" };
};

/**
 * 고용한 에이전트의 상태와 도구 권한. 실행 기록(`deployment_run`)은 2026-11-19 에 지웠다.
 */
export const deploymentContract = (ready: () => Promise<Store>, A: string, B: string): void =>
{
    it("고용한 에이전트는 처음에 활성이고, 상태를 바꾸면 그 시각과 이유가 남고 이유를 비우면 삭제된다", async () =>
    {
        const store = await ready();
        const deployment = await store.getAgentInstance(A, (await hireOne(store, A)).id) ?? { id: "" };

        expect(deployment).toMatchObject({ status: "active" });
        expect(Object.keys(deployment).filter((key) => ["pausedReason", "statusChangedAt"].includes(key))).toEqual([]);

        expect(await store.updateAgentInstance(A, deployment.id, { status: "paused", pausedReason: { type: "manual" } }, "2026-11-05T01:00:00.000Z"))
            .toMatchObject({ status: "paused", pausedReason: { type: "manual" }, statusChangedAt: "2026-11-05T01:00:00.000Z" });

        const resumed = await store.updateAgentInstance(A, deployment.id, { status: "active", pausedReason: null }, "2026-11-05T03:00:00.000Z");

        expect(resumed).toMatchObject({ status: "active", statusChangedAt: "2026-11-05T03:00:00.000Z" });
        expect(typeof resumed === "object" && "pausedReason" in resumed).toBe(false);
        expect(await store.getAgentInstance(A, deployment.id)).toEqual(resumed);
    });

    it("보관한 에이전트는 더 바꾸지 못하고, 다른 테넌트의 고용한 에이전트는 바꾸지 못한다", async () =>
    {
        const store = await ready();
        const deployment = await hireOne(store, A);

        expect(await store.updateAgentInstance(B, deployment.id, { status: "paused" }, "2026-11-05T01:00:00.000Z")).toBeUndefined();
        expect(await store.updateAgentInstance(A, deployment.id, { status: "archived", pausedReason: null }, "2026-11-05T02:00:00.000Z")).toMatchObject({ status: "archived" });
        expect(await store.updateAgentInstance(A, deployment.id, { status: "active" }, "2026-11-05T03:00:00.000Z")).toBe("archived");
        expect(await store.getAgentInstance(A, deployment.id)).toMatchObject({ status: "archived", statusChangedAt: "2026-11-05T02:00:00.000Z" });
    });

    it("고용한 에이전트의 도구 권한은 처음에 없고, 바꾸면 통째로 바뀌며 다른 칸은 그대로다. 빈 모음으로 바꾸면 칸이 빠진다", async () =>
    {
        const store = await ready();
        const deployment = await hireOne(store, A);
        const permissions = { builtin: { bash: "always_ask" as const }, apps: { linear: { default: "off" as const, tools: { list_issues: "always_allow" as const } } } };

        expect(await store.getAgentInstance(A, deployment.id)).not.toHaveProperty("toolPermissions");
        expect(await store.updateAgentInstance(A, deployment.id, { toolPermissions: permissions }, "2026-11-05T01:00:00.000Z")).toMatchObject({ status: "active", toolPermissions: permissions });
        expect(await store.getAgentInstance(A, deployment.id)).not.toHaveProperty("statusChangedAt");
        expect(await store.updateAgentInstance(A, deployment.id, { status: "paused" }, "2026-11-05T02:00:00.000Z")).toMatchObject({ toolPermissions: permissions });
        expect(await store.updateAgentInstance(A, deployment.id, { toolPermissions: {} }, "2026-11-05T03:00:00.000Z")).not.toHaveProperty("toolPermissions");
    });

    it("두 조직: 다른 조직의 고용한 에이전트의 도구 권한은 바꾸지 못하고, 보관한 고용한 에이전트도 바꾸지 못한다", async () =>
    {
        const store = await ready();
        const deployment = await hireOne(store, A);

        expect(await store.updateAgentInstance(B, deployment.id, { toolPermissions: { builtin: { bash: "off" } } }, "2026-11-05T01:00:00.000Z")).toBeUndefined();
        expect(await store.getAgentInstance(A, deployment.id)).not.toHaveProperty("toolPermissions");
        await store.updateAgentInstance(A, deployment.id, { status: "archived" }, "2026-11-05T02:00:00.000Z");
        expect(await store.updateAgentInstance(A, deployment.id, { toolPermissions: { builtin: { bash: "off" } } }, "2026-11-05T03:00:00.000Z")).toBe("archived");
    });

    it("두 조직: 정의와 고용한 에이전트의 목록은 그 조직에서도 그 사람의 줄만 돌려준다(두 사람)", async () =>
    {
        const store = await ready();
        const mine = await ownedPair(store, A, ME, "내 비서");
        const theirs = await ownedPair(store, A, OTHER, "동료의 비서");
        const elsewhere = await ownedPair(store, B, ME, "이웃 조직의 비서");

        expect((await store.listAgents(A, ME)).map((row) => row.id)).toEqual([mine.agentId]);
        expect((await store.listAgents(A, OTHER)).map((row) => row.id)).toEqual([theirs.agentId]);
        expect((await store.listAgents(B, ME)).map((row) => row.id)).toEqual([elsewhere.agentId]);
        expect(await store.getAgent(A, mine.agentId)).toMatchObject({ createdBy: ME });

        expect((await store.listAgentInstances(A, undefined, ME)).map((row) => row.id)).toEqual([mine.instanceId]);
        expect((await store.listAgentInstances(A, theirs.agentId, ME)).map((row) => row.id)).toEqual([]);
        expect((await store.listAgentInstances(A, undefined, OTHER)).map((row) => row.id)).toEqual([theirs.instanceId]);
        expect((await store.listAgentInstances(B, undefined, ME)).map((row) => row.id)).toEqual([elsewhere.instanceId]);
        expect(await store.getAgentInstance(A, mine.instanceId)).toMatchObject({ hiredBy: ME });
        expect(await store.getAgentInstance(B, mine.instanceId)).toBeUndefined();

        // 주인을 주지 않으면 조직의 줄 모두다(커널의 명부 · 하모니 찾기가 쓴다)
        expect((await store.listAgents(A)).map((row) => row.id).sort()).toEqual([mine.agentId, theirs.agentId].sort());
    });
};
