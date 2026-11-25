import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";

import { coordinatorIn } from "@os-playground/agents/contract";

import { postgresStore, type PostgresStore } from "./postgres-store";

/**
 * Higgs 에 둔 프로젝트 공간의 표(2026-11-25, `20261125000000_higgs_drive.sql`). 포트로 재는 것은 DB 의 계약(`contract-projects.ts` · `contract-drive.ts`)이
 * 메모리 DB 와 함께 재고, 여기서는 Postgres 만 갖는 것을 잰다: 드라이브 자리를 바꾸지 못하게 하는 트리거, 셋 가운데 하나만 드는 몸 검사,
 * 함께 들어온 색인 커서의 비교 후 교체. `DATABASE_URL` 이 있을 때만 실행된다.
 *
 * ⚠ 테스트마다 테넌트를 통째로 비운다. 다른 일에 쓰는 DB 를 가리키지 않는다.
 */
const url = process.env["DATABASE_URL"];
const opened: Array<PostgresStore> = [];
const at = "2026-11-25T01:00:00.000Z";
const author = { type: "user_actor", userId: "u" } as const;

afterAll(async () =>
{
    await Promise.all(opened.map((store) => store.close()));
});

/** 빈 DB 와 조직 하나, 그 조직의 사람 · 코디네이터를 세운다 */
const fresh = async (): Promise<{ readonly store: PostgresStore; readonly tenantId: string; readonly person: string; readonly sql: (text: string, values?: ReadonlyArray<unknown>) => Promise<string> }> =>
{
    const store = postgresStore(url ?? "");
    const client = new pg.Client({ connectionString: url });
    const tenantId = crypto.randomUUID();

    opened.push(store);
    await client.connect();
    await client.query("truncate os.tenant cascade");
    await client.end();
    await store.ensureTenant({ id: tenantId, name: "가" }, at);

    const person = (await store.ensureMember(tenantId, { userId: crypto.randomUUID(), role: "owner", name: "주인" }, at)).userId;

    /** SQL 한 문장을 따로 보내 오류 글을 돌려준다. 받았으면 `done` 이다 */
    const sql = async (text: string, values: ReadonlyArray<unknown> = []): Promise<string> =>
    {
        const each = new pg.Client({ connectionString: url });

        await each.connect();

        const outcome = await each.query(text, [...values]).then(() => "done", (error: Error) => error.message);

        await each.end();

        return outcome;
    };

    return { store, tenantId, person, sql };
};

describe.skipIf(url === undefined)("Postgres 의 Higgs 드라이브", () =>
{
    it("프로젝트의 드라이브 자리는 바꾸지 못한다 — native 에서 higgs 로도, higgs 에서 native 로도. 다른 칸은 고친다", async () =>
    {
        const { store, tenantId, person, sql } = await fresh();
        const coordinator = await coordinatorIn(store, tenantId);
        const higgs = await store.createProject(tenantId, { id: crypto.randomUUID(), name: "Higgs", createdAt: at, createdBy: person, pinned: false, coordinator, driveBackend: "higgs" });
        const native = await store.createProject(tenantId, { id: crypto.randomUUID(), name: "native", createdAt: at, createdBy: person, pinned: false, coordinator });

        expect(await sql("update os.project set drive_backend = 'native' where id = $1", [higgs?.id])).toMatch("프로젝트의 드라이브 자리는 바꾸지 못해요");
        expect(await sql("update os.project set drive_backend = 'higgs' where id = $1", [native?.id])).toMatch("프로젝트의 드라이브 자리는 바꾸지 못해요");
        expect(await sql("update os.project set name = '이름만' where id = $1", [higgs?.id])).toBe("done");
        expect(await store.getProject(tenantId, higgs?.id ?? "")).toMatchObject({ name: "이름만", driveBackend: "higgs" });
        expect(await store.getProject(tenantId, native?.id ?? "")).not.toHaveProperty("driveBackend");
    });

    it("드라이브 자리는 native 와 higgs 만 받고, 적지 않은 줄은 native 다", async () =>
    {
        const { store, tenantId, person, sql } = await fresh();
        const coordinator = await coordinatorIn(store, tenantId);

        expect(await sql(
            "insert into os.project (id, tenant_id, name, created_at, coordinator_agent_instance_id, created_by, drive_backend) values ($1, $2, '이상한', now(), $3, $4, 'ftp')",
            [crypto.randomUUID(), tenantId, coordinator.instanceId, person],
        )).toMatch(/project_drive_backend_check/);

        const id = crypto.randomUUID();

        expect(await sql("insert into os.project (id, tenant_id, name, created_at, coordinator_agent_instance_id, created_by) values ($1, $2, '옛 길', now(), $3, $4)", [id, tenantId, coordinator.instanceId, person])).toBe("done");
        expect(await store.getProject(tenantId, id)).not.toHaveProperty("driveBackend");
    });

    it("버전과 지금 파일의 줄은 글 · 바이트 저장소의 자리 · Higgs 의 자리 가운데 하나만 든다", async () =>
    {
        const { store, tenantId, sql } = await fresh();
        const spaceId = (await store.ensureSpace(tenantId, { id: crypto.randomUUID(), scope: { kind: "org" }, createdAt: at }))?.id ?? "";

        await store.writeDriveFile(tenantId, spaceId, { id: crypto.randomUUID(), fileId: crypto.randomUUID(), path: "표.csv", blob: { kind: "higgs", commit: "c1", hash: "h1", size: 3, mediaType: "text/csv" }, author, now: at });

        const version = (await store.driveFileVersions(tenantId, spaceId, "표.csv"))[0]?.id;
        const insert = (columns: string, values: string): Promise<string> =>
            sql(
                `insert into os.drive_file_version (id, space_id, tenant_id, file_id, path, version, operation, author, created_at, ${columns}) values ($1, $2, $3, $4, '다른.csv', 1, 'created', $5, now(), ${values})`,
                [crypto.randomUUID(), spaceId, tenantId, crypto.randomUUID(), JSON.stringify(author)],
            );

        // ⚠ Higgs 의 자리에 글이나 바이트 저장소의 자리를 섞으면 거절한다. 반만 적은 Higgs 의 자리도 거절한다
        expect(await sql("update os.drive_file set content = '글' where space_id = $1", [spaceId])).toMatch(/drive_file_body/);
        expect(await sql("update os.drive_file set blob_key = 'drive/a/b/c/d', sha256 = $2 where space_id = $1", [spaceId, "a".repeat(64)])).toMatch(/drive_file_body/);
        expect(await sql("update os.drive_file set higgs_hash = null where space_id = $1", [spaceId])).toMatch(/drive_file_body/);
        expect(await insert("content, higgs_commit, higgs_hash, size, media_type", "'글', 'c1', 'h1', 3, 'text/csv'")).toMatch(/drive_file_version_body/);
        expect(await insert("blob_key, sha256, higgs_commit, higgs_hash, size, media_type", `'drive/a/b/c/e', '${"b".repeat(64)}', 'c1', 'h1', 3, 'text/csv'`)).toMatch(/drive_file_version_body/);
        expect(await insert("higgs_commit, size, media_type", "'c1', 3, 'text/csv'")).toMatch(/drive_file_version_body/);
        expect(await insert("higgs_commit, higgs_hash, size, media_type", "'c1', 'h1', 3, 'text/csv'")).toBe("done");
        // ⚠ 버전은 덧붙이기만 한다. Higgs 의 자리도 고치지 못한다
        expect(await sql("update os.drive_file_version set higgs_commit = 'c2' where id = $1", [version])).toMatch(/덧붙이기만 하는 표/);
    });

    it("같은 기대 값으로 색인 커서를 함께 바꾸면 하나만 이기고, 커서는 이긴 쪽의 값이다", async () =>
    {
        const { store, tenantId } = await fresh();
        const space = await store.ensureSpace(tenantId, { id: crypto.randomUUID(), scope: { kind: "org" }, createdAt: at });
        const spaceId = space?.id ?? "";
        const second = postgresStore(url ?? "");

        opened.push(second);

        const first = await Promise.all(["c1-가", "c1-나", "c1-다", "c1-라"].map((next, index) => (index % 2 === 0 ? store : second).setIndexedCommit(tenantId, spaceId, undefined, next)));
        const winner = ["c1-가", "c1-나", "c1-다", "c1-라"][first.indexOf(true)];

        expect(first.filter((won) => won)).toHaveLength(1);
        expect((await store.getSpace(tenantId, { kind: "org" }))?.indexedCommit).toBe(winner);

        const next = await Promise.all(["c2-가", "c2-나", "c2-다"].map((value, index) => (index % 2 === 0 ? second : store).setIndexedCommit(tenantId, spaceId, winner, value)));

        expect(next.filter((won) => won)).toHaveLength(1);
    });
});
