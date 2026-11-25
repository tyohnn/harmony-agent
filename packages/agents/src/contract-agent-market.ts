import { expect, it } from "vitest";

import { blankConfig, type AgentConfig } from "./definition";
import type { Store } from "./store";
import type { NewMarketVersion } from "./store-agent-market";

/**
 * DB 계약 가운데 에이전트 마켓플레이스(2026-11-23). `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ 마켓 게시본은 전역 표다. 읽기와 심사는 조직을 가리지 않고, 올리기 · 거두기 · 올린 줄의 목록은 올린 조직으로 좁힌다. 다른 조직의 사람도 심사를 통과한 버전으로
 *    고용하고, 그 고용한 에이전트는 고용한 조직의 것이다.
 * ⚠ 전역 목록에는 다른 장면 · 지난 실행의 줄도 섞이므로 그 장면이 세운 번호로만 견준다.
 */
const id = (): string => crypto.randomUUID();

const at = (minute: number): string => new Date(Date.UTC(2026, 10, 23, 2, minute)).toISOString();

const MAKER = "00000000-0000-4000-8000-000000000301";
const TAKER = "00000000-0000-4000-8000-000000000302";

/** 주인이 만든 정의와 그 버전 둘 */
const sourceIn = async (store: Store, tenantId: string, name = "마켓 조사"): Promise<{ readonly agentId: string; readonly v1: AgentConfig; readonly v2: AgentConfig }> =>
{
    const v1 = { ...blankConfig(name), apps: [] };
    const v2 = { ...v1, name: `${name} 2`, description: "새 설명" };
    const agent = await store.createAgent(tenantId, { id: id(), config: v1, now: at(0), createdBy: MAKER });

    await store.updateAgent(tenantId, agent.id, v2, at(1));

    return { agentId: agent.id, v1, v2 };
};

const submitting = (agentId: string, version: number, config: AgentConfig, minute: number, publishedBy = MAKER): NewMarketVersion =>
    ({ id: id(), agentId, publishedBy, version, config, categories: ["research"], now: at(minute) });

const approve = (store: Store, listingId: string, version: number, minute: number) =>
    store.decideMarketVersion(listingId, version, { review: "approved", by: "reviewer", now: at(minute) });

/** 받은 사람이 마켓 게시본의 그 버전으로 고용한다 */
const hireMarket = async (store: Store, tenantId: string, marketListingId: string, version: number) =>
{
    const memory = await store.createMemoryStore(tenantId, { id: id(), name: "받은", createdAt: at(5) });

    return store.hire(tenantId, { id: id(), marketListingId, agentVersion: version, name: "받은 조사", home: "/homes/market", memoryStoreId: memory.id, hiredAt: at(5), hiredBy: TAKER });
};

export const agentMarketContract = (ready: () => Promise<Store>, A: string, B: string): void =>
{
    it("두 조직: AgentMarketStore.submitMarketVersion · AgentMarketStore.listTenantMarketListings 는 그 조직의 정의만 올리고 그 조직이 올린 줄만 나열하며, 전역 읽기는 모든 조직에 같다", async () =>
    {
        const store = await ready();
        const mine = await sourceIn(store, A);
        const theirs = await sourceIn(store, B);
        const listing = await store.submitMarketVersion(A, submitting(mine.agentId, 1, mine.v1, 2));
        const other = await store.submitMarketVersion(B, submitting(theirs.agentId, 1, theirs.v1, 2));

        expect(listing).toMatchObject({ publisher: { kind: "person", tenantId: A, userId: MAKER, agentId: mine.agentId }, latestVersion: 1, latestReview: "in_review", withdrawn: false, name: mine.v1.name, categories: ["research"] });
        expect(listing).not.toHaveProperty("version");
        expect(await store.submitMarketVersion(B, submitting(mine.agentId, 1, mine.v1, 3))).toBeUndefined();
        expect((await store.listTenantMarketListings(A, { agentId: mine.agentId })).map((row) => row.id)).toEqual([listing?.id]);
        expect((await store.listTenantMarketListings(A)).map((row) => row.id)).not.toContain(other?.id);
        expect((await store.listTenantMarketListings(B, { agentId: mine.agentId }))).toEqual([]);
        expect((await store.getMarketListing(listing?.id ?? ""))?.id).toBe(listing?.id);
        expect((await store.getMarketVersion(listing?.id ?? "", 1))?.config).toEqual(mine.v1);
        expect(await store.getMarketListing(id())).toBeUndefined();
    });

    it("두 조직: AgentMarketStore.withdrawMarketListing · AgentMarketStore.withdrawMarketListingsBy 는 다른 조직의 줄을 바꾸지 못하고, 거둔 줄도 버전의 설정은 남는다", async () =>
    {
        const store = await ready();
        const mine = await sourceIn(store, A);
        const theirs = await sourceIn(store, B);
        // ⚠ 이 장면만의 사람이다. 다른 장면이 같은 사람으로 올린 줄이 섞이지 않게 한다
        const maker = id();
        const listing = await store.submitMarketVersion(A, submitting(mine.agentId, 1, mine.v1, 2, maker));
        const other = await store.submitMarketVersion(B, submitting(theirs.agentId, 1, theirs.v1, 2, maker));

        expect(await store.withdrawMarketListing(B, listing?.id ?? "", at(3))).toBeUndefined();
        expect(await store.withdrawMarketListingsBy(B, maker, at(3))).toBe(1);
        expect(await store.getMarketListing(listing?.id ?? "")).toMatchObject({ withdrawn: false });
        expect(await store.getMarketListing(other?.id ?? "")).toMatchObject({ withdrawn: true });
        expect(await store.withdrawMarketListing(A, listing?.id ?? "", at(4))).toMatchObject({ withdrawn: true, updatedAt: at(4) });
        // 이미 거둔 줄은 그대로다
        expect(await store.withdrawMarketListing(A, listing?.id ?? "", at(5))).toMatchObject({ updatedAt: at(4) });
        expect((await store.getMarketVersion(listing?.id ?? "", 1))?.config).toEqual(mine.v1);
    });

    it("마켓 게시본은 정의마다 한 줄이고, 새 버전은 심사 중으로 더해지며 심사를 통과한 버전만 선다", async () =>
    {
        const store = await ready();
        const source = await sourceIn(store, A);
        const first = await store.submitMarketVersion(A, submitting(source.agentId, 1, source.v1, 2));
        const listingId = first?.id ?? "";

        expect((await store.listMarketListings({ inReview: true })).map((row) => row.id)).toContain(listingId);
        expect((await store.listMarketListings({ standing: true })).map((row) => row.id)).not.toContain(listingId);
        expect(await store.decideMarketVersion(listingId, 9, { review: "approved", by: "reviewer", now: at(3) })).toBeUndefined();
        expect(await approve(store, listingId, 1, 3)).toMatchObject({ version: 1, latestVersion: 1, latestReview: "approved" });
        expect(await approve(store, listingId, 1, 4)).toBe("not-in-review");
        expect((await store.listMarketListings({ standing: true })).map((row) => row.id)).toContain(listingId);

        const second = await store.submitMarketVersion(A, submitting(source.agentId, 2, source.v2, 5));

        // 심사 중에는 앞서 통과한 버전이 그대로 서고, 이름도 그 버전의 것이다
        expect(second).toMatchObject({ id: listingId, version: 1, latestVersion: 2, latestReview: "in_review", name: source.v1.name });
        expect((await store.listMarketListings({ standing: true })).map((row) => row.id)).toContain(listingId);

        const rejected = await store.decideMarketVersion(listingId, 2, { review: "rejected", by: "reviewer", now: at(6), reason: "설명이 부족해요" });

        expect(rejected).toMatchObject({ version: 1, latestReview: "rejected", rejectReason: "설명이 부족해요" });
        expect(await store.getMarketVersion(listingId, 2)).toMatchObject({ review: "rejected", rejectReason: "설명이 부족해요", reviewedBy: "reviewer", reviewedAt: at(6) });
        expect(await store.listTenantMarketListings(A, { agentId: source.agentId })).toHaveLength(1);
    });

    it("거절된 버전을 거뒀다가 다시 올리면 그 버전은 이유 없이 심사 중으로 돌아간다", async () =>
    {
        const store = await ready();
        const source = await sourceIn(store, A);
        const listing = await store.submitMarketVersion(A, submitting(source.agentId, 1, source.v1, 2));
        const listingId = listing?.id ?? "";

        await store.decideMarketVersion(listingId, 1, { review: "rejected", by: "reviewer", now: at(3), reason: "설명이 부족해요" });
        await store.withdrawMarketListing(A, listingId, at(4));

        expect(await store.submitMarketVersion(A, submitting(source.agentId, 1, source.v1, 5))).toMatchObject({ withdrawn: false, latestVersion: 1, latestReview: "in_review" });
        expect(await store.getMarketListing(listingId)).not.toHaveProperty("rejectReason");
        expect((await store.listMarketListings({ inReview: true })).map((row) => row.id)).toContain(listingId);
    });

    it("마켓 게시본의 올린 사람은 바뀌지 않고, 같은 정의를 다른 사람이 올리면 받지 않는다", async () =>
    {
        const store = await ready();
        const source = await sourceIn(store, A);
        const listing = await store.submitMarketVersion(A, submitting(source.agentId, 1, source.v1, 2));

        expect(await store.submitMarketVersion(A, submitting(source.agentId, 2, source.v2, 3, TAKER))).toBeUndefined();
        expect(await store.getMarketListing(listing?.id ?? "")).toMatchObject({ publisher: { userId: MAKER }, latestVersion: 1 });
        expect(await store.getMarketVersion(listing?.id ?? "", 2)).toBeUndefined();
    });

    it("두 조직: DeploymentStore.hire 는 다른 조직의 마켓 게시본도 심사를 통과한 버전으로만 고용하고, 고용한 줄은 고용한 조직의 것이다", async () =>
    {
        const store = await ready();
        const source = await sourceIn(store, A);
        const listing = await store.submitMarketVersion(A, submitting(source.agentId, 1, source.v1, 2));
        const listingId = listing?.id ?? "";

        expect(await hireMarket(store, B, listingId, 1)).toBeUndefined();
        await approve(store, listingId, 1, 3);

        const hired = await hireMarket(store, B, listingId, 1);

        expect(hired).toMatchObject({ tenantId: B, marketListingId: listingId, agentVersion: 1, hiredBy: TAKER, status: "active" });
        expect(hired).not.toHaveProperty("agentId");
        expect(hired).not.toHaveProperty("listingId");
        expect(await store.getAgentInstance(A, hired?.id ?? "")).toBeUndefined();
        expect((await store.listAgentInstances(A, undefined, TAKER)).map((row) => row.id)).not.toContain(hired?.id);
        expect(await hireMarket(store, B, listingId, 2)).toBeUndefined();

        const memory = await store.createMemoryStore(A, { id: id(), name: "둘", createdAt: at(5) });

        expect(await store.hire(A, { id: id(), agentId: source.agentId, marketListingId: listingId, agentVersion: 1, name: "둘 다", home: "/homes/both", memoryStoreId: memory.id, hiredAt: at(5), hiredBy: TAKER })).toBeUndefined();
    });

    it("두 조직: DeploymentStore.updateAgentInstance 는 마켓 게시본으로 고용한 줄을 심사를 통과한 버전으로만 옮기고, 다른 조직은 그 줄을 바꾸지 못한다", async () =>
    {
        const store = await ready();
        const source = await sourceIn(store, A);
        const listing = await store.submitMarketVersion(A, submitting(source.agentId, 1, source.v1, 2));
        const listingId = listing?.id ?? "";

        await approve(store, listingId, 1, 3);

        const hired = await hireMarket(store, B, listingId, 1);

        await store.submitMarketVersion(A, submitting(source.agentId, 2, source.v2, 6));
        expect(await store.updateAgentInstance(B, hired?.id ?? "", { agentVersion: 2 }, at(7))).toBeUndefined();

        await approve(store, listingId, 2, 8);

        expect(await store.updateAgentInstance(A, hired?.id ?? "", { agentVersion: 2 }, at(9))).toBeUndefined();
        expect(await store.updateAgentInstance(B, hired?.id ?? "", { agentVersion: 2 }, at(9))).toMatchObject({ marketListingId: listingId, agentVersion: 2 });
    });

    it("운영의 게시본은 열쇠마다 한 줄이고 심사 없이 서며, 설정이 바뀔 때만 새 버전을 더한다", async () =>
    {
        const store = await ready();
        const key = `contract-${id()}`;
        const v1 = { ...blankConfig("운영 조사"), apps: [] };
        const made = await store.syncOperatorListing({ id: id(), key, config: v1, categories: ["research"], now: at(1) });

        expect(made).toMatchObject({ publisher: { kind: "operator", key }, version: 1, latestVersion: 1, latestReview: "approved", name: "운영 조사" });
        expect(await store.syncOperatorListing({ id: id(), key, config: v1, categories: ["research"], now: at(2) })).toMatchObject({ id: made.id, version: 1, updatedAt: at(1) });

        const changed = await store.syncOperatorListing({ id: id(), key, config: { ...v1, system: "새 지침" }, categories: ["docs"], now: at(3) });

        expect(changed).toMatchObject({ id: made.id, version: 2, latestVersion: 2, categories: ["docs"] });
        expect((await store.getMarketVersion(made.id, 1))?.config).toEqual(v1);
        expect(await store.withdrawMarketListing(A, made.id, at(4))).toBeUndefined();
    });

    it("운영의 정의에서 지운 열쇠의 게시본은 거두고, 열쇠가 돌아오면 다시 선다", async () =>
    {
        const store = await ready();
        const kept = `contract-kept-${id()}`;
        const gone = `contract-gone-${id()}`;
        const config = { ...blankConfig("운영 조사"), apps: [] };
        const stays = await store.syncOperatorListing({ id: id(), key: kept, config, categories: ["research"], now: at(1) });
        const leaves = await store.syncOperatorListing({ id: id(), key: gone, config, categories: ["research"], now: at(1) });
        // ⚠ 전역 표라 다른 장면 · 지난 실행이 세운 운영의 줄도 함께 거둬진다. 이 장면의 두 줄로만 견준다
        const others = (await store.listMarketListings({ standing: true })).flatMap((row) => (row.publisher.kind === "operator" && row.id !== leaves.id ? [row.publisher.key] : []));

        expect(await store.withdrawOperatorListings([kept, ...others], at(2))).toBeGreaterThanOrEqual(1);
        expect(await store.getMarketListing(leaves.id)).toMatchObject({ withdrawn: true });
        expect(await store.getMarketListing(stays.id)).toMatchObject({ withdrawn: false });
        expect(await store.syncOperatorListing({ id: id(), key: gone, config, categories: ["research"], now: at(3) })).toMatchObject({ id: leaves.id, withdrawn: false, version: 1 });
    });
};
