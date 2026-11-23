import { expect, it } from "vitest";

import type { ByteSweepStore } from "./store-byte-sweep";

/**
 * DB 계약 가운데 지울 바이트의 대기열(2026-11-23). `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ DB 는 키를 넣고 읽고 빼기만 한다. 어느 키를 넣는지와 바이트를 지우는 일은 넣는 쪽과 커널이 정한다.
 */
const key = (): string => `drive/${crypto.randomUUID()}/${crypto.randomUUID()}/f/v`;

const at = (minute: number): string => new Date(Date.UTC(2026, 10, 23, 9, minute)).toISOString();

export const byteSweepContract = (ready: () => Promise<ByteSweepStore>, A: string, B: string): void =>
{
    it("지울 바이트의 키는 조직마다 한 줄이다. 다시 넣어도 하나이고, 뺀 키는 다시 나오지 않는다", async () =>
    {
        const store = await ready();
        const [first, second] = [key(), key()];

        await store.queueByteSweep(A, [first, second], at(1));
        await store.queueByteSweep(A, [first], at(2));

        expect([...await store.listByteSweep(A, 10)].sort()).toEqual([first, second].sort());
        expect(await store.clearByteSweep(A, [first, first])).toBe(1);
        expect(await store.clearByteSweep(A, [first])).toBe(0);
        expect(await store.listByteSweep(A, 10)).toEqual([second]);
    });

    it("대기열은 먼저 넣은 키부터 상한만큼 읽는다 — 서버가 뜰 때마다 조금씩 지워도 오래 기다린 키가 먼저 지워지게", async () =>
    {
        const store = await ready();
        const [early, late, later] = [key(), key(), key()];

        await store.queueByteSweep(A, [later], at(3));
        await store.queueByteSweep(A, [early], at(1));
        await store.queueByteSweep(A, [late], at(2));

        expect(await store.listByteSweep(A, 2)).toEqual([early, late]);
        expect(await store.listByteSweep(A, 0)).toEqual([]);
    });

    it("두 조직: ByteSweepStore.queueByteSweep · ByteSweepStore.listByteSweep · ByteSweepStore.clearByteSweep 은 남의 조직의 키를 읽거나 빼지 않는다", async () =>
    {
        const store = await ready();
        const [mine, theirs] = [key(), key()];

        await store.queueByteSweep(A, [mine], at(1));
        await store.queueByteSweep(B, [theirs], at(1));

        expect(await store.listByteSweep(A, 10)).toEqual([mine]);
        expect(await store.clearByteSweep(A, [theirs])).toBe(0);
        expect(await store.listByteSweep(B, 10)).toEqual([theirs]);
        // ⚠ 같은 키가 두 조직에 들어도 줄은 조직마다다
        await store.queueByteSweep(B, [mine], at(2));
        expect(await store.clearByteSweep(B, [mine])).toBe(1);
        expect(await store.listByteSweep(A, 10)).toEqual([mine]);
    });
};
