import { describe, expect, it } from "vitest";

import type { DriveBlob } from "./drive-bytes";
import type { FileAuthor, FileVersion } from "./drive";
import { emptyLedger, type LedgerState } from "./ledger";
import { memoryStore } from "./memory-store";

/**
 * 메모리 DB 가 옮기기 전의 버전(지난 파일 DB 의 텍스트)을 옮긴 위치로 바꾸는 일. 포트로는 옮기기 전의 버전을 만들 수 없어 상태를 지어 넣는다.
 * Postgres DB 의 같은 규칙은 `packages/store/src/postgres-store.test.ts` 가 SQL 로 지은 줄로 확인한다.
 */
const A = "00000000-0000-4000-8000-0000000000a1";
const B = "00000000-0000-4000-8000-0000000000b1";
const SPACE = "00000000-0000-4000-8000-0000000000a2";
const OTHER = "00000000-0000-4000-8000-0000000000b2";
const person: FileAuthor = { type: "user_actor", userId: "00000000-0000-4000-8000-0000000000a3" };

const inline = (id: string, spaceId: string, path: string, version: number, text: string, createdAt: string): FileVersion =>
    ({ id, spaceId, fileId: `${spaceId}-${path}`, path, version, operation: version === 1 ? "created" : "modified", body: { kind: "inline", text }, author: person, createdAt });

const seeded = (): LedgerState =>
{
    const state = emptyLedger();

    state.spaces[SPACE] = { id: SPACE, tenantId: A, scope: { kind: "org" }, createdAt: "2026-11-05T00:00:00.000Z" };
    state.spaces[OTHER] = { id: OTHER, tenantId: B, scope: { kind: "org" }, createdAt: "2026-11-05T00:00:00.000Z" };
    state.driveLog[SPACE] = [inline("v1", SPACE, "가이드.md", 1, "첫 버전", "2026-11-05T00:01:00.000Z"), inline("v2", SPACE, "가이드.md", 2, "둘째 버전", "2026-11-05T00:02:00.000Z")];
    state.driveLog[OTHER] = [inline("w1", OTHER, "남의.md", 1, "남의 버전", "2026-11-05T00:00:30.000Z")];
    state.driveFiles[SPACE] = { "가이드.md": { spaceId: SPACE, fileId: `${SPACE}-가이드.md`, path: "가이드.md", version: 2, size: 10, mediaType: "text/markdown", body: { kind: "inline", text: "둘째 버전" }, author: person, updatedAt: "2026-11-05T00:02:00.000Z" } };
    state.driveFiles[OTHER] = {};

    return state;
};

const blob = (sha: string): DriveBlob => ({ key: `drive/${A}/${SPACE}/${"a".repeat(64)}/${sha}`, size: 10, sha256: sha.repeat(64).slice(0, 64), mediaType: "text/markdown" });

describe("메모리 DB 의 옮기기", () =>
{
    it("옮기기 전의 버전은 그 텍스트로 읽히고, 옮기면 그 버전과 (지금 버전이면) 지금 파일이 함께 옮긴 위치로 바뀌며 다른 칸은 그대로다. 두 번 옮기지 않는다", async () =>
    {
        const store = memoryStore(seeded());

        expect((await store.readDriveFile(A, SPACE, "가이드.md"))?.body).toEqual({ kind: "inline", text: "둘째 버전" });
        expect(await store.moveDriveVersion(A, SPACE, "v1", blob("1"))).toBe(true);
        expect((await store.readDriveFile(A, SPACE, "가이드.md"))?.body).toEqual({ kind: "inline", text: "둘째 버전" });
        expect(await store.moveDriveVersion(A, SPACE, "v2", blob("2"))).toBe(true);
        expect(await store.moveDriveVersion(A, SPACE, "v2", blob("3"))).toBe(false);

        expect(await store.readDriveFile(A, SPACE, "가이드.md")).toMatchObject({ version: 2, author: person, updatedAt: "2026-11-05T00:02:00.000Z", body: { kind: "stored", blob: blob("2") } });
        expect((await store.driveFileVersions(A, SPACE, "가이드.md")).map((version) => [version.version, version.operation, version.createdAt, version.body?.kind]))
            .toEqual([[1, "created", "2026-11-05T00:01:00.000Z", "stored"], [2, "modified", "2026-11-05T00:02:00.000Z", "stored"]]);
    });

    it("옮기기 전의 버전의 목록은 그 조직의 것만 오래된 차례로 상한까지 주고, 다른 조직의 버전은 옮기지 못한다", async () =>
    {
        const store = memoryStore(seeded());

        expect((await store.listInlineDriveVersions(A, 10)).map((version) => [version.id, version.text])).toEqual([["v1", "첫 버전"], ["v2", "둘째 버전"]]);
        expect((await store.listInlineDriveVersions(A, 1)).map((version) => version.id)).toEqual(["v1"]);
        expect(await store.moveDriveVersion(A, OTHER, "w1", blob("4"))).toBe(false);
        expect(await store.moveDriveVersion(B, SPACE, "v1", blob("5"))).toBe(false);
    });
});
