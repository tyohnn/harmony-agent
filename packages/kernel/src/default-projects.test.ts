import { afterEach, describe, expect, it, vi } from "vitest";

import { defaultProjectOf, emptyLedger, memoryStore, type Principal, type Store } from "@os-playground/agents";

import { kernelEnv, kernelFor, type KernelConfig, type KernelEnv } from "./config";
import { ensureHarmonyAndDefaultProjects } from "./default-projects";
import { harmonyOf } from "./harmony";
import { acceptInvitation, changeMember, createOrganization, inviteMember } from "./organizations";
import { listProjects } from "./projects";

/**
 * 사람마다 하나인 기본 프로젝트(2026-11-20, `docs/decisions/2026-11-20-팀을-걷고-사람마다-기본-프로젝트를-둔다.md`). 규칙은 도메인의 `default-project.ts` 이고
 * (조직, 사람)마다 하나는 DB 의 계약(`contract-default-projects.ts`)이 잰다. 여기서는 조직을 세우고 들어오는 흐름이 그 사람에게 기본 프로젝트를 세우는지 잰다.
 */
const NOW = new Date("2026-11-20T09:00:00.000Z");
const LATER = new Date("2026-11-20T10:00:00.000Z");

const OWNER = { userId: "00000000-0000-4000-8000-0000000003a1", name: "주인", email: "owner@playground.local" };
const PEER = { userId: "00000000-0000-4000-8000-0000000003a2", name: "새 동료", email: "peer@playground.local" };

const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);

afterEach(() => errors.mockClear());

const fresh = (): KernelEnv => ({ ...kernelEnv({ PATH: process.env.PATH }, "/"), store: memoryStore(emptyLedger()) });

const as = (env: KernelEnv, tenantId: string, person: { readonly userId: string; readonly name: string }, role: "owner" | "member"): KernelConfig =>
    kernelFor(tenantId, { kind: "person", userId: person.userId, role, name: person.name } satisfies Principal, env);

const founded = async (env: KernelEnv): Promise<KernelConfig> =>
{
    const created = await createOrganization(env, OWNER, "새 조직", NOW);

    return as(env, created.kind === "created" ? created.tenant.id : "", OWNER, "owner");
};

/** DB 를 오가는 수를 센다. 메서드 하나를 부르는 것이 Postgres 에서 한 번 이상 오가는 것이다 */
const countingStore = (store: Store): { readonly store: Store; readonly calls: () => number } =>
{
    let calls = 0;
    const counted = new Proxy(store, {
        get: (target, key, receiver) =>
        {
            const value: unknown = Reflect.get(target, key, receiver);

            if (typeof value !== "function")
            {
                return value;
            }

            return (...args: ReadonlyArray<unknown>): unknown =>
            {
                calls += 1;

                return Reflect.apply(value, target, args);
            };
        },
    });

    return { store: counted, calls: () => calls };
};

/** 주인이 PEER 를 초대하고 PEER 가 받는다 */
const join = async (env: KernelEnv, owner: KernelConfig): Promise<void> =>
{
    const invited = await inviteMember(owner, { email: PEER.email }, NOW);

    await acceptInvitation(env, PEER, invited.kind === "invited" ? invited.token : "", LATER);
};

describe("기본 프로젝트", () =>
{
    it("조직을 세우거나 조직에 들어오면 그 사람의 기본 프로젝트가 하나 서고 코디네이터는 하모니다", async () =>
    {
        const env = fresh();
        const owner = await founded(env);
        const harmony = await harmonyOf(owner);

        expect(defaultProjectOf(await env.store.listProjects(owner.tenantId), OWNER.userId)).toMatchObject({
            name: "기본 프로젝트",
            isDefault: true,
            visibility: "private",
            coordinator: { type: "instance", instanceId: harmony?.id },
        });

        await join(env, owner);

        const projects = await env.store.listProjects(owner.tenantId);

        expect(defaultProjectOf(projects, PEER.userId)).toMatchObject({ isDefault: true, coordinator: { type: "instance", instanceId: harmony?.id } });
        expect(projects.filter((project) => project.isDefault === true)).toHaveLength(2);
        // ⚠ 기본 프로젝트는 비공개라 그 사람이 보고, 남의 기본 프로젝트는 소유자가 아니면 보지 못한다
        expect((await listProjects(as(env, owner.tenantId, PEER, "member"))).map((project) => project.createdBy)).toEqual([PEER.userId]);
    });

    it("서버가 뜰 때 기본 프로젝트가 없는 사람에게도 하나 서고, 다시 떠도 둘째가 서지 않는다", async () =>
    {
        const env = fresh();
        const owner = await founded(env);

        // ⚠ 기본 프로젝트가 서기 전의 구성원(초대를 지나지 않고 DB 에만 선 사람)
        await env.store.ensureMember(owner.tenantId, { userId: PEER.userId, role: "member", name: PEER.name });
        await ensureHarmonyAndDefaultProjects(env, LATER);
        await ensureHarmonyAndDefaultProjects(env, LATER);

        const projects = await env.store.listProjects(owner.tenantId);

        expect(projects.filter((project) => project.isDefault === true).map((project) => project.createdBy).sort()).toEqual([OWNER.userId, PEER.userId].sort());
    });

    it("서버가 뜰 때의 맞추기는 이미 맞춘 조직을 건너뛰어 DB 를 오가는 수가 조직 수 · 사람 수에 비례하지 않는다 — 늦은 DB 에서 첫 요청이 3분 넘게 밀렸다", async () =>
    {
        const callsWith = async (orgs: number): Promise<{ readonly settled: number; readonly oneDue: number }> =>
        {
            const env = fresh();
            let owner: KernelConfig | undefined;

            for (let index = 0; index < orgs; index += 1)
            {
                owner = await founded(env);
                await env.store.ensureMember(owner.tenantId, { userId: crypto.randomUUID(), role: "member", name: `구성원 ${index}` });
            }

            await ensureHarmonyAndDefaultProjects(env, LATER);

            const counted = countingStore(env.store);
            const watched = { ...env, store: counted.store };

            await ensureHarmonyAndDefaultProjects(watched, LATER);

            const settled = counted.calls();

            // ⚠ 한 조직에만 기본 프로젝트가 없는 사람이 생기면 그 조직만 맞춘다
            await env.store.ensureMember(owner?.tenantId ?? "", { userId: PEER.userId, role: "member", name: PEER.name });
            await ensureHarmonyAndDefaultProjects(watched, LATER);

            return { settled, oneDue: counted.calls() - settled };
        };

        const few = await callsWith(1);
        const many = await callsWith(6);

        expect(few.settled).toBe(1);
        expect(many.settled).toBe(few.settled);
        expect(many.oneDue).toBe(few.oneDue);
    });

    it("기본 프로젝트만 남은 사람은 조직에서 뺄 수 있고, 그 사람의 기본 프로젝트는 지워지지 않고 남는다", async () =>
    {
        const env = fresh();
        const owner = await founded(env);

        await join(env, owner);

        expect(await changeMember(owner, PEER.userId, { kind: "remove" }, LATER)).toEqual({ kind: "changed" });
        expect(defaultProjectOf(await env.store.listProjects(owner.tenantId), PEER.userId)).toMatchObject({ isDefault: true });
    });
});
