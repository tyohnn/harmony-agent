import { expect, it } from "vitest";

import type { ToggleStore } from "./store-toggles";

/**
 * 장부 계약 가운데 사람이 끈 커넥터 · 스킬(2026-11-11). `storeContract` 가 같은 묶음 안에서 부른다.
 *
 * ⚠ 장부는 (조직, 사람)마다 끈 것만 적고 읽는다. 무엇을 끌 수 있는지와 어느 차례에 거는지는 커널이 정한다.
 */
const id = (): string => crypto.randomUUID();

const at = (minute: number): string => new Date(Date.UTC(2026, 10, 11, 9, minute)).toISOString();

export const toggleContract = (ready: () => Promise<ToggleStore>, A: string, B: string): void =>
{
    it("끈 것만 적는다. 다시 켜면 그 줄이 사라지고, 적은 적 없는 것은 켜진 것이다", async () =>
    {
        const store = await ready();
        const me = id();

        expect(await store.listTurnedOff(A, me)).toEqual([]);

        await store.setToggle(A, me, { kind: "app", id: "notion" }, false, at(1));
        await store.setToggle(A, me, { kind: "app", id: "notion" }, false, at(2));
        await store.setToggle(A, me, { kind: "skill", id: "todo:triage" }, false, at(3));
        await store.setToggle(A, me, { kind: "app", id: "github" }, true, at(4));

        expect(await store.listTurnedOff(A, me)).toEqual([{ kind: "app", id: "notion" }, { kind: "skill", id: "todo:triage" }]);

        await store.setToggle(A, me, { kind: "app", id: "notion" }, true, at(5));

        expect(await store.listTurnedOff(A, me)).toEqual([{ kind: "skill", id: "todo:triage" }]);
    });

    it("끈 목록은 사람마다 따로다. 한 사람이 끈 앱이 다른 사람에게는 켜져 있다", async () =>
    {
        const store = await ready();
        const [me, colleague] = [id(), id()];

        await store.setToggle(A, me, { kind: "app", id: "notion" }, false, at(1));

        expect(await store.listTurnedOff(A, me)).toEqual([{ kind: "app", id: "notion" }]);
        expect(await store.listTurnedOff(A, colleague)).toEqual([]);
    });

    it("앱과 스킬은 번호가 같아도 따로 적힌다", async () =>
    {
        const store = await ready();
        const me = id();

        await store.setToggle(A, me, { kind: "skill", id: "todo" }, false, at(1));
        await store.setToggle(A, me, { kind: "app", id: "todo" }, true, at(2));

        expect(await store.listTurnedOff(A, me)).toEqual([{ kind: "skill", id: "todo" }]);
    });

    it("두 조직: ToggleStore.setToggle · ToggleStore.listTurnedOff. 다른 조직에서 끈 것은 읽히지 않고, 다른 조직에서 켜도 지워지지 않는다", async () =>
    {
        const store = await ready();
        const person = id();

        await store.setToggle(B, person, { kind: "app", id: "notion" }, false, at(1));

        expect(await store.listTurnedOff(A, person)).toEqual([]);

        await store.setToggle(A, person, { kind: "app", id: "notion" }, true, at(2));

        expect(await store.listTurnedOff(B, person)).toEqual([{ kind: "app", id: "notion" }]);
    });
};
