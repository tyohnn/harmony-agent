import { expect, it } from "vitest";

import type { ToggleStore } from "./store-toggles";
import { toggleSeatKey } from "./toggle";

/**
 * DB 계약 가운데 자리마다 끈 커넥터 · 스킬(2026-11-11). `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ DB 는 자리마다 끈 것만 적고 읽는다. 무엇을 끌 수 있는지, 누가 바꾸는지와 어느 턴에 거는지는 커널이 정한다.
 */
const id = (): string => crypto.randomUUID();

const at = (minute: number): string => new Date(Date.UTC(2026, 10, 11, 9, minute)).toISOString();

const dm = (instanceId: string, userId: string): string => toggleSeatKey({ kind: "dm", instanceId, userId });

export const toggleContract = (ready: () => Promise<ToggleStore>, A: string, B: string): void =>
{
    it("끈 것만 적는다. 다시 켜면 그 줄이 사라지고, 적은 적 없는 것은 켜진 것이다", async () =>
    {
        const store = await ready();
        const seat = dm(id(), id());

        expect(await store.listTurnedOff(A, seat)).toEqual([]);

        await store.setToggle(A, seat, { kind: "app", id: "notion" }, false, at(1));
        await store.setToggle(A, seat, { kind: "app", id: "notion" }, false, at(2));
        await store.setToggle(A, seat, { kind: "skill", id: "todo:triage" }, false, at(3));
        await store.setToggle(A, seat, { kind: "app", id: "github" }, true, at(4));

        expect(await store.listTurnedOff(A, seat)).toEqual([{ kind: "app", id: "notion" }, { kind: "skill", id: "todo:triage" }]);

        await store.setToggle(A, seat, { kind: "app", id: "notion" }, true, at(5));

        expect(await store.listTurnedOff(A, seat)).toEqual([{ kind: "skill", id: "todo:triage" }]);
    });

    it("DM 의 끈 목록은 사람마다 · 고용한 에이전트마다 따로이고, 채널의 끈 목록은 채널마다 하나다", async () =>
    {
        const store = await ready();
        const [me, colleague, harmony, writer, team] = [id(), id(), id(), id(), id()];

        await store.setToggle(A, dm(harmony, me), { kind: "app", id: "notion" }, false, at(1));
        await store.setToggle(A, toggleSeatKey({ kind: "project", projectId: team }), { kind: "app", id: "slack" }, false, at(2));

        expect(await store.listTurnedOff(A, dm(harmony, me))).toEqual([{ kind: "app", id: "notion" }]);
        expect(await store.listTurnedOff(A, dm(writer, me))).toEqual([]);
        expect(await store.listTurnedOff(A, dm(harmony, colleague))).toEqual([]);
        expect(await store.listTurnedOff(A, toggleSeatKey({ kind: "project", projectId: team }))).toEqual([{ kind: "app", id: "slack" }]);
        expect(await store.listTurnedOff(A, toggleSeatKey({ kind: "project", projectId: writer }))).toEqual([]);

        // 다른 자리에서 켜도 그 자리의 줄은 삭제되지 않는다
        await store.setToggle(A, dm(writer, me), { kind: "app", id: "notion" }, true, at(3));

        expect(await store.listTurnedOff(A, dm(harmony, me))).toEqual([{ kind: "app", id: "notion" }]);
    });

    it("앱과 스킬은 번호가 같아도 따로 적힌다", async () =>
    {
        const store = await ready();
        const seat = dm(id(), id());

        await store.setToggle(A, seat, { kind: "skill", id: "todo" }, false, at(1));
        await store.setToggle(A, seat, { kind: "app", id: "todo" }, true, at(2));

        expect(await store.listTurnedOff(A, seat)).toEqual([{ kind: "skill", id: "todo" }]);
    });

    it("두 조직: ToggleStore.setToggle · ToggleStore.listTurnedOff. 다른 조직에서 끈 것은 읽히지 않고, 다른 조직에서 켜도 삭제되지 않는다", async () =>
    {
        const store = await ready();
        const seat = dm(id(), id());

        await store.setToggle(B, seat, { kind: "app", id: "notion" }, false, at(1));

        expect(await store.listTurnedOff(A, seat)).toEqual([]);

        await store.setToggle(A, seat, { kind: "app", id: "notion" }, true, at(2));

        expect(await store.listTurnedOff(B, seat)).toEqual([{ kind: "app", id: "notion" }]);
    });
};
