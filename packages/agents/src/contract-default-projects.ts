import { expect, it } from "vitest";

import { coordinatorIn, makerIn } from "./contract-fixtures";
import type { NewDefaultProject, Store } from "./store";
import type { AgentActor } from "./roster";

/**
 * DB 계약 가운데 사람마다 하나인 기본 프로젝트(2026-11-20, `default-project.ts`). `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ DB 는 (조직, 만든 사람)마다 하나와 참조(그 조직의 사람 · 고용한 에이전트)만 지킨다. 언제 세우고 코디네이터가 누구인지는 커널이 정한다.
 */
const at = "2026-11-20T01:00:00.000Z";

const draft = (createdBy: string, coordinator: AgentActor): NewDefaultProject => ({
    id: crypto.randomUUID(),
    name: "기본 프로젝트",
    createdAt: at,
    createdBy,
    pinned: true,
    coordinator,
    visibility: "private",
});

export const defaultProjectContract = (ready: () => Promise<Store>, a: string, b: string): void =>
{
    it("기본 프로젝트는 사람마다 하나다. 다시 들어와도 둘째가 서지 않는다", async () =>
    {
        const store = await ready();
        const harmony = await coordinatorIn(store, a, "하모니");
        const me = await makerIn(store, a, "나");
        const peer = await makerIn(store, a, "동료");

        const first = await store.ensureDefaultProject(a, draft(me, harmony));
        const again = await store.ensureDefaultProject(a, draft(me, harmony));

        expect(first).toMatchObject({ createdBy: me, isDefault: true, coordinator: harmony, visibility: "private", name: "기본 프로젝트" });
        expect(again?.id).toBe(first?.id);

        // ⚠ 조직에서 빠졌다가 다시 들어와도 그 사람의 기본 프로젝트는 그대로 하나다
        await store.removeMember(a, me, at);
        await store.ensureMember(a, { userId: me, role: "member", name: "나" });

        expect((await store.ensureDefaultProject(a, draft(me, harmony)))?.id).toBe(first?.id);

        const theirs = await store.ensureDefaultProject(a, draft(peer, harmony));
        const defaults = (await store.listProjects(a)).filter((project) => project.isDefault === true);

        expect(theirs?.id).not.toBe(first?.id);
        expect(defaults.filter((project) => project.createdBy === me)).toHaveLength(1);
        expect(defaults.filter((project) => project.createdBy === peer)).toHaveLength(1);
    });

    it("기본 프로젝트가 아닌 프로젝트에는 isDefault 칸이 없고, updateProject 로 기본 프로젝트가 되지 않는다", async () =>
    {
        const store = await ready();
        const harmony = await coordinatorIn(store, a, "하모니");
        const me = await makerIn(store, a, "나");
        const made = await store.createProject(a, { id: crypto.randomUUID(), name: "가을 캠페인", createdAt: at, createdBy: me, pinned: false, coordinator: harmony });

        expect(made).not.toHaveProperty("isDefault");
        expect(await store.updateProject(a, made?.id ?? "", { name: "겨울 캠페인" })).not.toHaveProperty("isDefault");

        // ⚠ 보통 프로젝트를 먼저 만들었어도 기본 프로젝트는 따로 하나 선다
        expect(await store.ensureDefaultProject(a, draft(me, harmony))).toMatchObject({ isDefault: true, createdBy: me });
    });

    it("기본 프로젝트도 드라이브를 어디에 두는지 세울 때 적고, 적지 않으면 native 다. 있던 기본 프로젝트를 돌려줄 때는 받은 값을 버린다", async () =>
    {
        const store = await ready();
        const harmony = await coordinatorIn(store, a, "하모니");
        const me = await makerIn(store, a, "나");
        const peer = await makerIn(store, a, "동료");
        const mine = await store.ensureDefaultProject(a, { ...draft(me, harmony), driveBackend: "higgs" });

        expect(mine).toMatchObject({ isDefault: true, driveBackend: "higgs" });
        expect(await store.ensureDefaultProject(a, { ...draft(me, harmony), driveBackend: "native" })).toMatchObject({ id: mine?.id, driveBackend: "higgs" });
        expect(await store.ensureDefaultProject(a, draft(peer, harmony))).not.toHaveProperty("driveBackend");
    });

    it("두 조직: ProjectStore.ensureDefaultProject 는 다른 조직의 사람이나 고용한 에이전트로 기본 프로젝트를 세우지 못하고, 세운 기본 프로젝트는 다른 조직의 목록에 없다", async () =>
    {
        const store = await ready();
        const harmonyA = await coordinatorIn(store, a, "하모니");
        const harmonyB = await coordinatorIn(store, b, "하모니");
        const inA = await makerIn(store, a, "나");
        const inB = await makerIn(store, b, "이웃");

        expect(await store.ensureDefaultProject(a, draft(inB, harmonyA))).toBeUndefined();
        expect(await store.ensureDefaultProject(a, draft(inA, harmonyB))).toBeUndefined();

        const mine = await store.ensureDefaultProject(a, draft(inA, harmonyA));

        expect(mine).toMatchObject({ createdBy: inA, isDefault: true });
        expect((await store.listProjects(b)).some((project) => project.id === mine?.id)).toBe(false);
        expect(await store.getProject(b, mine?.id ?? "")).toBeUndefined();
        expect((await store.ensureDefaultProject(b, draft(inB, harmonyB)))?.id).not.toBe(mine?.id);
    });
};
