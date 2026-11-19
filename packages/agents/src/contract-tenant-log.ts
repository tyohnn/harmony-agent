import { expect, it } from "vitest";

import type { TenantLogStore } from "./store-tenant-log";
import type { NewTenantEvent } from "./tenant-log";

/**
 * DB 계약 가운데 조직의 이벤트 로그와 소비자의 커서(2026-11-19). `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ 무엇을 남기고 누가 깨어나는지는 도메인(`tenant-log.ts`)과 커널이 정한다. DB 는 번호 · 차례 · 조직 · 보관 기한 · 커서만 지킨다.
 */
const at = (day: number, minute = 0): string => new Date(Date.UTC(2026, 10, day, 9, minute)).toISOString();

const event = (topic: string, when: string = at(19)): NewTenantEvent => ({ kind: "message.posted", topics: [topic], at: when });

const CONSUMER = "thread-notes";

export const tenantLogContract = (ready: () => Promise<TenantLogStore>, A: string, B: string): void =>
{
    it("덧붙인 이벤트는 그 조직 안에서 1부터 빈틈없이 늘어나는 번호를 받는다", async () =>
    {
        const store = await ready();
        const first = await store.appendTenantEvent(A, event("channel:team:t1"));
        const second = await store.appendTenantEvent(A, { kind: "session.event", topics: ["session:s1", "shell"], at: at(19, 1) });
        const third = await store.appendTenantEvent(A, event("channel:team:t2"));

        expect([first.seq, second.seq, third.seq]).toEqual([1, 2, 3]);
        expect(second).toEqual({ seq: 2, kind: "session.event", topics: ["session:s1", "shell"], at: at(19, 1) });
        expect((await store.readTenantEvents(A, 0)).head).toBe(3);
    });

    it("같은 조직에 동시에 덧붙여도 번호가 겹치거나 비지 않고, 커서 뒤를 읽으면 커밋된 차례 그대로다 — 늦게 커밋된 줄을 건너뛰지 않게", async () =>
    {
        const store = await ready();
        const count = 40;
        const seen: Array<number> = [];
        let cursor = 0;
        let done = false;

        // ⚠ 덧붙이는 동안 커서 뒤를 계속 읽는다. 읽을 때마다 커서 바로 뒤부터 빈틈없이 이어져야 한다
        const reader = (async (): Promise<void> =>
        {
            while (!done || cursor < count)
            {
                const read = await store.readTenantEvents(A, cursor, 7);

                expect(read.reset).toBe(false);
                read.events.forEach((each, index) => expect(each.seq).toBe(cursor + index + 1));
                seen.push(...read.events.map((each) => each.seq));
                cursor = read.events.at(-1)?.seq ?? cursor;
                await new Promise((resolve) => setTimeout(resolve, 1));
            }
        })();

        const appended = await Promise.all(Array.from({ length: count }, (_, index) => store.appendTenantEvent(A, event(`session:${index}`))));

        done = true;
        await reader;

        expect(appended.map((each) => each.seq).sort((left, right) => left - right)).toEqual(Array.from({ length: count }, (_, index) => index + 1));
        expect(seen).toEqual(Array.from({ length: count }, (_, index) => index + 1));
    });

    it("커서 뒤의 이벤트를 한도만큼 차례대로 돌려주고, 커서와 같은 번호는 들어가지 않는다", async () =>
    {
        const store = await ready();

        for (const topic of ["a", "b", "c", "d", "e"])
        {
            await store.appendTenantEvent(A, event(`channel:team:${topic}`));
        }

        const read = await store.readTenantEvents(A, 2, 2);

        expect(read.events.map((each) => [each.seq, each.topics])).toEqual([[3, ["channel:team:c"]], [4, ["channel:team:d"]]]);
        expect(read).toMatchObject({ head: 5, reset: false, through: 4 });
        expect(await store.readTenantEvents(A, 5)).toEqual({ events: [], head: 5, reset: false, through: 5 });
        expect((await store.readTenantEvents(A, 4)).events.map((each) => each.seq)).toEqual([5]);
    });

    it("두 조직: TenantLogStore.appendTenantEvent · TenantLogStore.readTenantEvents · TenantLogStore.readLogCursor · TenantLogStore.advanceLogCursor — 한 조직의 이벤트는 다른 조직의 읽기 · 머리 번호 · 커서 어디에도 나오지 않고 번호도 따로 센다", async () =>
    {
        const store = await ready();

        await store.appendTenantEvent(A, event("channel:team:a1"));
        await store.appendTenantEvent(A, event("channel:team:a2"));
        await store.appendTenantEvent(A, event("channel:team:a3"));

        const inB = await store.appendTenantEvent(B, event("channel:team:b1"));
        const readB = await store.readTenantEvents(B, 0);

        expect(inB.seq).toBe(1);
        expect(readB).toEqual({ events: [{ seq: 1, kind: "message.posted", topics: ["channel:team:b1"], at: at(19) }], head: 1, reset: false, through: 1 });
        expect((await store.readTenantEvents(A, 0)).events.map((each) => each.topics[0])).toEqual(["channel:team:a1", "channel:team:a2", "channel:team:a3"]);
        expect(await store.advanceLogCursor(CONSUMER, A, 0, 3)).toBe(true);
        expect(await store.readLogCursor(CONSUMER, B)).toBe(0);
        expect(await store.advanceLogCursor(CONSUMER, B, 3, 4)).toBe(false);
        expect(await store.readLogCursor(CONSUMER, A)).toBe(3);
    });

    it("보관 기한이 지나 지운 이벤트보다 앞의 커서로 읽으면 「다시 맞추기(reset)」가 온다 — 놓친 것을 놓치지 않았다고 말하지 않는다", async () =>
    {
        const store = await ready();

        await store.appendTenantEvent(A, event("channel:team:old1", at(1)));
        await store.appendTenantEvent(A, event("channel:team:old2", at(2)));
        await store.appendTenantEvent(A, event("channel:team:new", at(19)));
        await store.appendTenantEvent(B, event("channel:team:other", at(19)));

        expect(await store.pruneTenantEvents(at(12))).toBe(2);
        expect(await store.readTenantEvents(A, 0)).toEqual({ events: [], head: 3, reset: true, through: 0 });
        expect(await store.readTenantEvents(A, 1)).toMatchObject({ head: 3, reset: true });
        expect(await store.readTenantEvents(A, 2)).toEqual({ events: [{ seq: 3, kind: "message.posted", topics: ["channel:team:new"], at: at(19) }], head: 3, reset: false, through: 3 });
        expect(await store.readTenantEvents(B, 0)).toMatchObject({ head: 1, reset: false });
        expect(await store.readTenantEvents(A, 9)).toMatchObject({ events: [], head: 3, reset: true });
        expect((await store.appendTenantEvent(A, event("channel:team:after", at(19)))).seq).toBe(4);
    });

    it("커서는 저장된 값이 from 과 같을 때만 넘어간다 — 두 소비자가 함께 넘겨도 한 번만 넘는다", async () =>
    {
        const store = await ready();

        expect(await store.readLogCursor(CONSUMER, A)).toBe(0);

        const moved = await Promise.all([store.advanceLogCursor(CONSUMER, A, 0, 5), store.advanceLogCursor(CONSUMER, A, 0, 7)]);
        const cursor = await store.readLogCursor(CONSUMER, A);

        expect(moved.filter((each) => each)).toHaveLength(1);
        expect(cursor).toBe(moved[0] === true ? 5 : 7);
        expect(await store.advanceLogCursor(CONSUMER, A, 0, 9)).toBe(false);
        expect(await store.advanceLogCursor(CONSUMER, A, cursor, 9)).toBe(true);
        expect(await store.readLogCursor(CONSUMER, A)).toBe(9);
        expect(await store.readLogCursor("다른 소비자", A)).toBe(0);
    });
};
