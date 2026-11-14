import { expect, it } from "vitest";

import type { Store } from "./store";

/**
 * 장부 계약 가운데 스킬 호출 기록(2026-11-10). `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ 호출은 사람 · 조직 · 스킬 · 때만 적는다. 내용(말 · 인자)은 적지 않는다.
 * ⚠ 「많이 사용됨」은 모든 조직의 합이고 앱의 스킬(`app:`)만 센다. 조직별 값은 응답에 없다.
 */
const id = (): string => crypto.randomUUID();

const day = (n: number): string => new Date(Date.UTC(2026, 10, n, 1, 0)).toISOString();

export const skillUsageContract = (ready: () => Promise<Store>, A: string, B: string): void =>
{
    const key = (): string => `app:usage-${id().slice(0, 8)}`;

    it("활동은 이 조직의 기간 안 호출 수이고 도입률은 그 기간에 호출한 사람 수다", async () =>
    {
        const store = await ready();
        const skill = key();
        const [ann, bob] = [id(), id()];

        await store.recordSkillCall(A, { id: id(), skill, userId: ann, at: day(1) });
        await store.recordSkillCall(A, { id: id(), skill, userId: ann, at: day(8) });
        await store.recordSkillCall(A, { id: id(), skill, userId: bob, at: day(9) });
        await store.recordSkillCall(A, { id: id(), skill, at: day(9) });

        expect((await store.skillUsage(A, [skill], day(5)))[skill]).toEqual({ adopters: 2, runs: 3 });
        expect((await store.skillUsage(A, [skill], day(9)))[skill]).toEqual({ adopters: 1, runs: 2 });
    });

    it("호출 기록이 없는 스킬은 응답에 없다", async () =>
    {
        const store = await ready();
        const skill = key();

        expect((await store.skillUsage(A, [skill], day(1)))[skill]).toBeUndefined();
    });

    it("두 조직: SkillUsageStore.recordSkillCall · SkillUsageStore.skillUsage 는 다른 조직의 호출을 세지 않는다", async () =>
    {
        const store = await ready();
        const skill = key();

        await store.recordSkillCall(A, { id: id(), skill, userId: id(), at: day(2) });
        await store.recordSkillCall(B, { id: id(), skill, userId: id(), at: day(2) });
        await store.recordSkillCall(B, { id: id(), skill, userId: id(), at: day(3) });

        expect((await store.skillUsage(A, [skill], day(1)))[skill]).toEqual({ adopters: 1, runs: 1 });
        expect((await store.skillUsage(B, [skill], day(1)))[skill]).toEqual({ adopters: 2, runs: 2 });
    });

    it("많이 사용됨은 모든 조직의 합이고 앱의 스킬만 센다", async () =>
    {
        const store = await ready();
        const skill = key();
        const own = `skill:${id()}`;

        await store.recordSkillCall(A, { id: id(), skill, userId: id(), at: day(2) });
        await store.recordSkillCall(B, { id: id(), skill, userId: id(), at: day(3) });
        await store.recordSkillCall(B, { id: id(), skill: own, userId: id(), at: day(3) });

        const popularity = await store.skillPopularity(day(1));

        expect(popularity[skill]).toBe(2);
        expect(popularity[own]).toBeUndefined();
        expect((await store.skillPopularity(day(3)))[skill]).toBe(1);
    });
};
