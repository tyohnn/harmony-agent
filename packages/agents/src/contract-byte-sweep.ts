import { expect, it } from "vitest";

import { driveObjectKey, type DriveBlob } from "./drive-bytes";
import type { ByteSweepStore } from "./store-byte-sweep";
import type { DriveStore } from "./store-drive";

/**
 * DB 계약 가운데 지울 바이트의 대기열(2026-11-23). `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ DB 는 키를 넣고 읽고 빼기만 하고, 읽을 때 그 키를 아직 가리키는 파일 · 버전이 있는지(`inUse`)만 싣는다. 바이트를 지우는 판정은 커널이 한다.
 */
const id = (): string => crypto.randomUUID();

const key = (): string => `drive/${id()}/${id()}/f/v`;

const at = (minute: number): string => new Date(Date.UTC(2026, 10, 23, 9, minute)).toISOString();

const keysOf = (rows: ReadonlyArray<{ readonly key: string }>): ReadonlyArray<string> => rows.map((row) => row.key);

export const byteSweepContract = (ready: () => Promise<ByteSweepStore & Pick<DriveStore, "ensureSpace" | "writeDriveFile">>, A: string, B: string): void =>
{
    it("지울 바이트의 키는 조직마다 한 줄이다. 다시 넣어도 하나이고, 뺀 키는 다시 나오지 않는다", async () =>
    {
        const store = await ready();
        const [first, second] = [key(), key()];

        await store.queueByteSweep(A, [first, second], at(1));
        await store.queueByteSweep(A, [first], at(2));

        expect([...keysOf(await store.listByteSweep(A, 10))].sort()).toEqual([first, second].sort());
        expect(await store.clearByteSweep(A, [first, first])).toBe(1);
        expect(await store.clearByteSweep(A, [first])).toBe(0);
        expect(await store.listByteSweep(A, 10)).toEqual([{ key: second, inUse: false }]);
    });

    it("대기열은 먼저 넣은 키부터 상한만큼 읽는다 — 서버가 뜰 때마다 조금씩 지워도 오래 기다린 키가 먼저 지워지게", async () =>
    {
        const store = await ready();
        const [early, late, later] = [key(), key(), key()];

        await store.queueByteSweep(A, [later], at(3));
        await store.queueByteSweep(A, [early], at(1));
        await store.queueByteSweep(A, [late], at(2));

        expect(keysOf(await store.listByteSweep(A, 2))).toEqual([early, late]);
        expect(await store.listByteSweep(A, 0)).toEqual([]);
    });

    it("그 조직의 지금 파일이나 지난 버전이 아직 가리키는 키는 쓰는 중으로 읽는다 — 되돌릴 수 없는 삭제가 판정을 지나게", async () =>
    {
        const store = await ready();
        const space = await store.ensureSpace(A, { id: id(), scope: { kind: "org" }, createdAt: at(0) });
        const spaceId = space?.id ?? "";
        const fileId = id();
        const blob = (versionId: string, sha: string): DriveBlob => ({ key: driveObjectKey({ tenantId: A, spaceId, fileId, versionId }), size: 3, sha256: sha.repeat(64), mediaType: "text/markdown" });
        const [older, current] = [blob(id(), "a"), blob(id(), "b")];
        const loose = key();

        await store.writeDriveFile(A, spaceId, { id: id(), fileId, path: "지침.md", blob: older, author: { type: "user_actor", userId: "u" }, now: at(1) });
        await store.writeDriveFile(A, spaceId, { id: id(), fileId, path: "지침.md", blob: current, author: { type: "user_actor", userId: "u" }, now: at(2) });
        await store.queueByteSweep(A, [older.key, current.key, loose], at(3));
        // ⚠ 같은 키가 남의 조직 대기열에 들어도 그 조직의 파일이 아니면 쓰는 중이 아니다
        await store.queueByteSweep(B, [current.key], at(3));

        expect([...await store.listByteSweep(A, 10)].sort((a, b) => a.key.localeCompare(b.key))).toEqual(
            [{ key: older.key, inUse: true }, { key: current.key, inUse: true }, { key: loose, inUse: false }].sort((a, b) => a.key.localeCompare(b.key)),
        );
        expect(await store.listByteSweep(B, 10)).toEqual([{ key: current.key, inUse: false }]);
    });

    it("두 조직: ByteSweepStore.queueByteSweep · ByteSweepStore.listByteSweep · ByteSweepStore.clearByteSweep 은 남의 조직의 키를 읽거나 빼지 않는다", async () =>
    {
        const store = await ready();
        const [mine, theirs] = [key(), key()];

        await store.queueByteSweep(A, [mine], at(1));
        await store.queueByteSweep(B, [theirs], at(1));

        expect(keysOf(await store.listByteSweep(A, 10))).toEqual([mine]);
        expect(await store.clearByteSweep(A, [theirs])).toBe(0);
        expect(keysOf(await store.listByteSweep(B, 10))).toEqual([theirs]);
        // ⚠ 같은 키가 두 조직에 들어도 줄은 조직마다다
        await store.queueByteSweep(B, [mine], at(2));
        expect(await store.clearByteSweep(B, [mine])).toBe(1);
        expect(keysOf(await store.listByteSweep(A, 10))).toEqual([mine]);
    });
};
