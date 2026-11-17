import type { LedgerState } from "./ledger";
import type { ToggleItem } from "./toggle";
import type { ToggleStore } from "./store-toggles";

/**
 * 메모리 DB 의 끈 커넥터 · 스킬(2026-11-11). 키는 (조직, 자리, 종류, 번호)라 Postgres 의 기본 키와 같은 규칙이다.
 */
const keyOf = (tenantId: string, seat: string, item: ToggleItem): string => JSON.stringify([tenantId, seat, item.kind, item.id]);

/** 글자의 부호 턴이다. Postgres 의 `collate "C"` 와 같게 비교한다 */
const byCode = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const ordered = (a: ToggleItem, b: ToggleItem): number => byCode(a.kind, b.kind) || byCode(a.id, b.id);

export const memoryToggles = (state: LedgerState, save: () => void): ToggleStore => ({
    setToggle: async (tenantId, seat, item, on, now) =>
    {
        const key = keyOf(tenantId, seat, item);
        const present = state.turnedOff[key] !== undefined;

        if (on && present)
        {
            delete state.turnedOff[key];
            save();
        }
        else if (!on && !present)
        {
            state.turnedOff[key] = { tenantId, seat, kind: item.kind, id: item.id, createdAt: now };
            save();
        }
    },
    listTurnedOff: async (tenantId, seat) =>
        Object.values(state.turnedOff)
            .filter((row) => row.tenantId === tenantId && row.seat === seat)
            .map((row): ToggleItem => ({ kind: row.kind, id: row.id }))
            .sort(ordered),
});
