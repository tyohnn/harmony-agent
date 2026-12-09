import { afterEach, describe, expect, it, vi } from "vitest";

import { emptyLedger, memoryStore, type Store, type UpkeepStore } from "@os-playground/agents";

import { kernelEnv, LOCAL_TENANT, LOCAL_USER, type KernelEnv } from "../config";
import { countingStore } from "../testing/counting-store";
import { NEIGHBOR_TENANT, seedAccounts, seedLocalAuth } from "./seed";

/**
 * 로컬 어댑터의 시드(`seed.ts`). 서버가 뜰 때마다 부르므로 이미 서 있으면 다시 쓰지 않는다(2026-11-24).
 */
const NOW = new Date("2026-11-24T09:00:00.000Z");

const fresh = (): KernelEnv & { readonly store: Store & UpkeepStore } => ({ ...kernelEnv({ PATH: process.env.PATH }, "/"), store: memoryStore(emptyLedger()) });

const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);

afterEach(() => errors.mockClear());

describe("로컬 어댑터의 시드", () =>
{
    it("시드가 이미 서 있으면 서버가 뜰 때 다시 쓰지 않고 몇 번의 읽기로 지난다 — 늦은 DB 에서 다시 세우느라 65번 오갔다", async () =>
    {
        const env = fresh();

        await seedLocalAuth(env, env.store, NOW);

        const counted = countingStore(env.store);

        await seedLocalAuth({ ...env, store: counted.store }, counted.store, NOW);

        // 계정마다 계정 · 소속 둘과 맞출 것 하나
        expect(counted.calls()).toBe(7);
    });

    it("조직 이름이나 구성원의 이름이 시드와 다르면 다시 세워 시드대로 맞춘다", async () =>
    {
        const env = fresh();

        await seedLocalAuth(env, env.store, NOW);
        await env.store.ensureTenant({ id: LOCAL_TENANT.id, name: "옛 이름" });
        await env.store.ensureMember(LOCAL_TENANT.id, { userId: LOCAL_USER.id, role: "owner", name: "나" });
        await seedLocalAuth(env, env.store, NOW);

        const memberships = await env.store.listMemberships(LOCAL_USER.id);

        expect(memberships.find((each) => each.tenantId === LOCAL_TENANT.id)).toMatchObject({ tenantName: LOCAL_TENANT.name, name: LOCAL_USER.name });
    });

    it("혼자 쓰는 시드(`LOCAL_SEED=solo`)면 김지수 계정과 Playground 하나만 서고 동료 · 이웃 계정과 이웃 조직은 서지 않는다", async () =>
    {
        const env = fresh();

        await seedLocalAuth(env, env.store, NOW, seedAccounts({ LOCAL_SEED: "solo" }));

        expect((await env.store.findLocalAccount("me@playground.local"))?.userId).toBe(LOCAL_USER.id);
        expect(await env.store.findLocalAccount("colleague@playground.local")).toBeUndefined();
        expect(await env.store.findLocalAccount("neighbor@playground.local")).toBeUndefined();
        expect((await env.store.listMemberships(LOCAL_USER.id)).map((each) => each.tenantId)).toEqual([LOCAL_TENANT.id]);
        expect((await env.store.listMemberships(LOCAL_USER.id)).some((each) => each.tenantId === NEIGHBOR_TENANT.id)).toBe(false);
    });

    it("혼자 쓰는 시드도 이미 서 있으면 다시 쓰지 않는다 — 계정 하나라 세 번 읽는다", async () =>
    {
        const env = fresh();
        const solo = seedAccounts({ LOCAL_SEED: "solo" });

        await seedLocalAuth(env, env.store, NOW, solo);

        const counted = countingStore(env.store);

        await seedLocalAuth({ ...env, store: counted.store }, counted.store, NOW, solo);

        expect(counted.calls()).toBe(3);
    });

    it("`LOCAL_SEED` 가 없으면 계정 셋을 그대로 세운다 — e2e 가 동료 · 이웃으로 들어간다", () =>
    {
        expect(seedAccounts({}).map((each) => each.email)).toEqual(["me@playground.local", "colleague@playground.local", "neighbor@playground.local"]);
    });
});
