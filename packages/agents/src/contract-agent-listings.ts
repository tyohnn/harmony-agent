import { expect, it } from "vitest";

import { blankConfig, type AgentConfig } from "./definition";
import type { Store } from "./store";
import type { NewAgentListing } from "./store-agent-listings";

/**
 * DB 계약 가운데 에이전트의 게시본(2026-11-23). `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ 조직 공유의 게시본은 그 조직의 것이다. 다른 조직에는 게시본도 그 버전도 없는 것과 같다.
 */
const id = (): string => crypto.randomUUID();

const at = (minute: number): string => new Date(Date.UTC(2026, 10, 23, 1, minute)).toISOString();

const MAKER = "00000000-0000-4000-8000-000000000201";
const TAKER = "00000000-0000-4000-8000-000000000202";

/** 주인이 만든 정의와 그 버전 둘. 2 버전은 이름과 설명을 바꿨다 */
const sourceIn = async (store: Store, tenantId: string, name = "조사"): Promise<{ readonly agentId: string; readonly v1: AgentConfig; readonly v2: AgentConfig }> =>
{
    const v1 = blankConfig(name);
    const v2 = { ...v1, name: `${name} 2`, description: "새 설명" };
    const agent = await store.createAgent(tenantId, { id: id(), config: v1, now: at(0), createdBy: MAKER });

    await store.updateAgent(tenantId, agent.id, v2, at(1));

    return { agentId: agent.id, v1, v2 };
};

const publishing = (agentId: string, version: number, config: AgentConfig, minute: number): NewAgentListing =>
    ({ id: id(), agentId, scope: "org", publishedBy: MAKER, version, config, now: at(minute) });

/** 받은 사람이 게시본의 그 버전으로 고용한다 */
const hireListing = async (store: Store, tenantId: string, listingId: string, version: number) =>
{
    const memory = await store.createMemoryStore(tenantId, { id: id(), name: "받은", createdAt: at(5) });

    return store.hire(tenantId, { id: id(), listingId, agentVersion: version, name: "받은 조사", home: "/homes/taken", memoryStoreId: memory.id, hiredAt: at(5), hiredBy: TAKER });
};

export const agentListingContract = (ready: () => Promise<Store>, A: string, B: string): void =>
{
    it("두 조직: AgentListingStore.publishAgentListing · AgentListingStore.getAgentListing · AgentListingStore.listAgentListings · AgentListingStore.getAgentListingVersion 는 그 조직의 게시본만 다루고, 남의 조직 정의는 게시하지 못한다", async () =>
    {
        const store = await ready();
        const mine = await sourceIn(store, A);
        const theirs = await sourceIn(store, B);
        const listing = await store.publishAgentListing(A, publishing(mine.agentId, 1, mine.v1, 2));
        const other = await store.publishAgentListing(B, publishing(theirs.agentId, 1, theirs.v1, 2));

        expect(listing).toMatchObject({ tenantId: A, agentId: mine.agentId, publishedBy: MAKER, scope: "org", status: "published", version: 1, name: mine.v1.name, publishedAt: at(2) });
        expect(await store.publishAgentListing(B, publishing(mine.agentId, 1, mine.v1, 3))).toBeUndefined();
        expect((await store.listAgentListings(A)).map((row) => row.id)).toEqual([listing?.id]);
        expect((await store.listAgentListings(A, { status: "published" })).map((row) => row.id)).toEqual([listing?.id]);
        expect((await store.listAgentListings(A, { agentId: theirs.agentId }))).toEqual([]);
        expect(await store.getAgentListing(A, other?.id ?? "")).toBeUndefined();
        expect(await store.getAgentListing(B, listing?.id ?? "")).toBeUndefined();
        expect(await store.getAgentListingVersion(B, listing?.id ?? "", 1)).toBeUndefined();
        expect((await store.getAgentListingVersion(A, listing?.id ?? "", 1))?.config).toEqual(mine.v1);
    });

    it("두 조직: AgentListingStore.withdrawAgentListing · AgentListingStore.withdrawAgentListingsBy 는 그 조직의 게시본만 거두고, 거둔 게시본도 버전의 설정은 남는다", async () =>
    {
        const store = await ready();
        const mine = await sourceIn(store, A);
        const theirs = await sourceIn(store, B);
        const listing = await store.publishAgentListing(A, publishing(mine.agentId, 1, mine.v1, 2));
        const other = await store.publishAgentListing(B, publishing(theirs.agentId, 1, theirs.v1, 2));

        expect(await store.withdrawAgentListing(B, listing?.id ?? "", at(3))).toBeUndefined();
        expect(await store.withdrawAgentListing(A, listing?.id ?? "", at(3))).toMatchObject({ status: "withdrawn", statusChangedAt: at(3) });
        // 이미 거둔 줄은 그대로다
        expect(await store.withdrawAgentListing(A, listing?.id ?? "", at(4))).toMatchObject({ statusChangedAt: at(3) });
        expect((await store.getAgentListingVersion(A, listing?.id ?? "", 1))?.config).toEqual(mine.v1);
        expect(await store.listAgentListings(A, { status: "published" })).toEqual([]);

        await store.publishAgentListing(A, publishing(mine.agentId, 1, mine.v1, 5));
        expect(await store.withdrawAgentListingsBy(A, MAKER, at(6))).toBe(1);
        expect(await store.getAgentListing(B, other?.id ?? "")).toMatchObject({ status: "published" });
    });

    it("게시본은 정의 · 범위마다 한 줄이고, 다시 게시하면 그 줄에 버전을 더하며 지난 버전의 설정은 그대로다", async () =>
    {
        const store = await ready();
        const source = await sourceIn(store, A);
        const first = await store.publishAgentListing(A, publishing(source.agentId, 1, source.v1, 2));

        await store.withdrawAgentListing(A, first?.id ?? "", at(3));

        const second = await store.publishAgentListing(A, publishing(source.agentId, 2, source.v2, 4));

        expect(second).toMatchObject({ id: first?.id, status: "published", version: 2, name: source.v2.name, description: "새 설명", publishedAt: at(2), statusChangedAt: at(4) });
        expect((await store.getAgentListingVersion(A, first?.id ?? "", 1))?.config).toEqual(source.v1);
        expect((await store.getAgentListingVersion(A, first?.id ?? "", 2))?.config).toEqual(source.v2);
        expect(await store.listAgentListings(A, { agentId: source.agentId })).toHaveLength(1);
    });

    it("두 조직: DeploymentStore.hire 는 그 조직의 게시본과 그 버전으로만 고용하고, 정의와 게시본을 함께 가리키지 못한다", async () =>
    {
        const store = await ready();
        const source = await sourceIn(store, A);
        const listing = await store.publishAgentListing(A, publishing(source.agentId, 1, source.v1, 2));
        const listingId = listing?.id ?? "";
        const hired = await hireListing(store, A, listingId, 1);

        expect(hired).toMatchObject({ listingId, agentVersion: 1, hiredBy: TAKER, status: "active" });
        expect(hired).not.toHaveProperty("agentId");
        expect(await store.getAgentInstance(B, hired?.id ?? "")).toBeUndefined();
        expect(await hireListing(store, B, listingId, 1)).toBeUndefined();
        expect(await hireListing(store, A, listingId, 9)).toBeUndefined();

        const memory = await store.createMemoryStore(A, { id: id(), name: "둘", createdAt: at(5) });

        expect(await store.hire(A, { id: id(), agentId: source.agentId, listingId, agentVersion: 1, name: "둘 다", home: "/homes/both", memoryStoreId: memory.id, hiredAt: at(5), hiredBy: TAKER })).toBeUndefined();
        // 정의로 고른 목록에는 게시본으로 고용한 줄이 들지 않는다
        expect((await store.listAgentInstances(A, source.agentId)).map((row) => row.id)).not.toContain(hired?.id);
        expect((await store.listAgentInstances(A, undefined, TAKER)).map((row) => row.id)).toEqual([hired?.id]);
    });

    it("두 조직: DeploymentStore.updateAgentInstance 는 게시본으로 고용한 줄만 그 게시본에 있는 버전으로 옮긴다", async () =>
    {
        const store = await ready();
        const source = await sourceIn(store, A);
        const listing = await store.publishAgentListing(A, publishing(source.agentId, 1, source.v1, 2));
        const listingId = listing?.id ?? "";
        const hired = await hireListing(store, A, listingId, 1);
        const own = await store.createMemoryStore(A, { id: id(), name: "내 것", createdAt: at(5) });
        const mine = await store.hire(A, { id: id(), agentId: source.agentId, name: "내 조사", home: "/homes/mine", memoryStoreId: own.id, hiredAt: at(5), hiredBy: MAKER });

        expect(await store.updateAgentInstance(A, hired?.id ?? "", { agentVersion: 2 }, at(6))).toBeUndefined();

        await store.publishAgentListing(A, publishing(source.agentId, 2, source.v2, 7));

        expect(await store.updateAgentInstance(B, hired?.id ?? "", { agentVersion: 2 }, at(8))).toBeUndefined();
        expect(await store.updateAgentInstance(A, mine?.id ?? "", { agentVersion: 2 }, at(8))).toBeUndefined();
        expect(await store.updateAgentInstance(A, hired?.id ?? "", { agentVersion: 2 }, at(8))).toMatchObject({ listingId, agentVersion: 2 });
        expect(await store.getAgentInstance(A, hired?.id ?? "")).toMatchObject({ agentVersion: 2 });
    });
};
