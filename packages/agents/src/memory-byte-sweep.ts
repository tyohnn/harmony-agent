import type { DriveBody } from "./drive";
import type { LedgerState } from "./ledger";
import type { ByteSweepStore } from "./store-byte-sweep";

/**
 * 메모리 DB 의 지울 바이트의 대기열(2026-11-23). 키는 (조직, 객체 키)라 Postgres 의 기본 키와 같은 규칙이다.
 * 읽을 때 그 조직의 공간에 든 지금 파일 · 버전이 그 키를 가리키는지(`inUse`)를 Postgres 의 `exists` 와 같게 본다.
 */
const keyOf = (tenantId: string, key: string): string => JSON.stringify([tenantId, key]);

/** 글자의 부호 차례다. Postgres 의 `collate "C"` 와 같게 견준다 */
const byCode = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const holdsKey = (body: DriveBody | null | undefined, key: string): boolean => body?.kind === "stored" && body.blob.key === key;

/** 그 조직의 공간에 든 지금 파일이나 버전이 그 키를 가리키는가 */
const inUse = (state: LedgerState, tenantId: string, key: string): boolean =>
    Object.values(state.spaces)
        .filter((space) => space.tenantId === tenantId)
        .some((space) =>
            Object.values(state.driveFiles[space.id] ?? {}).some((file) => holdsKey(file.body, key))
            || (state.driveLog[space.id] ?? []).some((version) => holdsKey(version.body, key)));

export const memoryByteSweep = (state: LedgerState, save: () => void): ByteSweepStore => ({
    queueByteSweep: async (tenantId, keys, now) =>
    {
        const fresh = [...new Set(keys)].filter((key) => state.byteSweep[keyOf(tenantId, key)] === undefined);

        for (const key of fresh)
        {
            state.byteSweep[keyOf(tenantId, key)] = { tenantId, key, queuedAt: now };
        }

        if (fresh.length > 0)
        {
            save();
        }
    },
    listByteSweep: async (tenantId, limit) =>
        Object.values(state.byteSweep)
            .filter((row) => row.tenantId === tenantId)
            .sort((a, b) => byCode(a.queuedAt, b.queuedAt) || byCode(a.key, b.key))
            .slice(0, Math.max(0, limit))
            .map((row) => ({ key: row.key, inUse: inUse(state, tenantId, row.key) })),
    clearByteSweep: async (tenantId, keys) =>
    {
        const gone = [...new Set(keys)].filter((key) => state.byteSweep[keyOf(tenantId, key)] !== undefined);

        for (const key of gone)
        {
            delete state.byteSweep[keyOf(tenantId, key)];
        }

        if (gone.length > 0)
        {
            save();
        }

        return gone.length;
    },
});
