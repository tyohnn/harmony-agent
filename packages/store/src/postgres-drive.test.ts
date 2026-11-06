import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";

import type { DriveBlob } from "@os-playground/collab";

import { postgresStore, type PostgresStore } from "./postgres-store";

/**
 * Postgres 장부가 옮기기 전의 줄(마이그레이션 `20261105970000` 전에 글로 적힌 판)을 바이트 저장소의 자리로 바꾸는 일. 포트로는 옮기기 전의 줄을
 * 만들 수 없어 SQL 로 지어 넣는다. `DATABASE_URL` 이 있을 때만 돈다.
 *
 * ⚠ 테스트마다 테넌트를 통째로 비운다. 다른 일에 쓰는 DB 를 가리키지 않는다.
 */
const url = process.env["DATABASE_URL"];
const opened: Array<PostgresStore> = [];

afterAll(async () =>
{
    await Promise.all(opened.map((store) => store.close()));
});

const TENANT = "00000000-0000-4000-8000-0000000000e7";
const OTHER = "00000000-0000-4000-8000-0000000000e8";
const author = { type: "user_actor", userId: "u" };

interface Seeded
{
    readonly store: PostgresStore;
    readonly spaceId: string;
    readonly fileId: string;
    readonly versions: readonly [string, string];
    readonly sql: (text: string, values?: ReadonlyArray<unknown>) => Promise<string>;
}

/** 옮기기 전의 판 둘(가이드.md 의 1 · 2판)과 그 지금 파일을 SQL 로 짓는다 */
const seeded = async (): Promise<Seeded> =>
{
    const store = postgresStore(url ?? "");
    const client = new pg.Client({ connectionString: url });
    const spaceId = crypto.randomUUID();
    const fileId = crypto.randomUUID();
    const versions = [crypto.randomUUID(), crypto.randomUUID()] as const;

    opened.push(store);
    await client.connect();
    await client.query("truncate org.tenant cascade");
    await store.ensureTenant({ id: TENANT, name: "가" });
    await store.ensureTenant({ id: OTHER, name: "나" });
    await client.query("insert into collab.drive_space (id, tenant_id, kind, created_at) values ($1, $2, 'org', now())", [spaceId, TENANT]);
    await client.query(
        `insert into collab.drive_file_version (id, space_id, tenant_id, file_id, path, version, operation, content, author, created_at) values
         ($1, $3, $4, $5, '가이드.md', 1, 'created', '첫 판', $6, '2026-11-05T00:01:00Z'),
         ($2, $3, $4, $5, '가이드.md', 2, 'modified', '둘째 판', $6, '2026-11-05T00:02:00Z')`,
        [versions[0], versions[1], spaceId, TENANT, fileId, JSON.stringify(author)],
    );
    await client.query(
        "insert into collab.drive_file (space_id, tenant_id, file_id, path, content, version, author, updated_at) values ($1, $2, $3, '가이드.md', '둘째 판', 2, $4, '2026-11-05T00:02:00Z')",
        [spaceId, TENANT, fileId, JSON.stringify(author)],
    );
    await client.end();

    const sql = async (text: string, values: ReadonlyArray<unknown> = []): Promise<string> =>
    {
        const each = new pg.Client({ connectionString: url });

        await each.connect();

        const outcome = await each.query(text, [...values]).then(() => "updated", (error: Error) => error.message);

        await each.end();

        return outcome;
    };

    return { store, spaceId, fileId, versions, sql };
};

const blob = (spaceId: string, fileId: string, sha: string): DriveBlob =>
    ({ key: `drive/${TENANT}/${spaceId}/${fileId}/${crypto.randomUUID()}`, size: 10, sha256: sha.repeat(64).slice(0, 64), mediaType: "text/markdown" });

describe.skipIf(url === undefined)("Postgres 장부의 옮기기", () =>
{
    it("옮기기 전의 줄은 그 글로 읽히고 크기는 글의 바이트 수이며, 옮기면 판과 (지금 판이면) 지금 파일이 함께 자리로 바뀌고 다른 칸은 그대로다", async () =>
    {
        const { store, spaceId, fileId, versions } = await seeded();
        const second = blob(spaceId, fileId, "2");

        expect(await store.readDriveFile(TENANT, spaceId, "가이드.md")).toMatchObject({ fileId, size: 10, mediaType: "text/markdown", body: { kind: "inline", text: "둘째 판" } });
        expect(await store.moveDriveVersion(TENANT, spaceId, versions[0], blob(spaceId, fileId, "1"))).toBe(true);
        expect((await store.readDriveFile(TENANT, spaceId, "가이드.md"))?.body.kind).toBe("inline");
        expect(await store.moveDriveVersion(TENANT, spaceId, versions[1], second)).toBe(true);
        expect(await store.moveDriveVersion(TENANT, spaceId, versions[1], blob(spaceId, fileId, "3"))).toBe(false);

        expect(await store.readDriveFile(TENANT, spaceId, "가이드.md")).toMatchObject({ fileId, version: 2, author, body: { kind: "stored", blob: second } });
        expect((await store.driveFileVersions(TENANT, spaceId, "가이드.md")).map((version) => [version.version, version.operation, version.createdAt, version.body?.kind]))
            .toEqual([[1, "created", "2026-11-05T00:01:00.000Z", "stored"], [2, "modified", "2026-11-05T00:02:00.000Z", "stored"]]);
    });

    it("옮기기 전의 판의 목록은 그 조직의 것만 오래된 차례로 상한까지 주고, 다른 조직의 이름으로는 옮기지 못한다", async () =>
    {
        const { store, spaceId, fileId, versions } = await seeded();

        expect((await store.listInlineDriveVersions(TENANT, 10)).map((version) => [version.id, version.fileId, version.text])).toEqual([[versions[0], fileId, "첫 판"], [versions[1], fileId, "둘째 판"]]);
        expect((await store.listInlineDriveVersions(TENANT, 1)).map((version) => version.id)).toEqual([versions[0]]);
        expect(await store.listInlineDriveVersions(OTHER, 10)).toEqual([]);
        expect(await store.moveDriveVersion(OTHER, spaceId, versions[0], blob(spaceId, fileId, "4"))).toBe(false);
    });

    it("판은 여전히 덧붙이기만 한다: 옮긴 판의 자리를 바꾸거나, 옮기며 다른 칸을 바꾸거나, 글을 고치는 것은 막는다", async () =>
    {
        const { store, spaceId, fileId, versions, sql } = await seeded();

        await store.moveDriveVersion(TENANT, spaceId, versions[0], blob(spaceId, fileId, "1"));

        expect(await sql("update collab.drive_file_version set blob_key = 'drive/x/y/z/w' where id = $1", [versions[0]])).toMatch(/덧붙이기만 하는 표/);
        expect(await sql("update collab.drive_file_version set content = null, blob_key = 'drive/x/y/z/w', size = 1, sha256 = $2, media_type = 'text/plain', version = 9 where id = $1", [versions[1], "c".repeat(64)])).toMatch(/덧붙이기만 하는 표/);
        expect(await sql("update collab.drive_file_version set content = '고친 판' where id = $1", [versions[1]])).toMatch(/덧붙이기만 하는 표/);
    });

    it("한 줄은 글과 자리 가운데 하나만 들고, 두 판이 같은 객체 열쇠를 가리키지 못한다", async () =>
    {
        const { store, spaceId, fileId, sql } = await seeded();
        const shared = blob(spaceId, fileId, "5");

        expect(await sql("update collab.drive_file set blob_key = 'drive/a/b/c/d', size = 1, sha256 = $1, media_type = 'text/plain' where tenant_id = $2", ["d".repeat(64), TENANT])).toMatch(/drive_file_body/);

        await store.writeDriveFile(TENANT, spaceId, { id: crypto.randomUUID(), fileId: crypto.randomUUID(), path: "a.md", blob: shared, author: { type: "user_actor", userId: "u" }, now: "2026-11-05T00:03:00.000Z" });

        await expect(store.writeDriveFile(TENANT, spaceId, { id: crypto.randomUUID(), fileId: crypto.randomUUID(), path: "b.md", blob: shared, author: { type: "user_actor", userId: "u" }, now: "2026-11-05T00:04:00.000Z" })).rejects.toThrow(/drive_file_version_blob_key/);
    });
});
