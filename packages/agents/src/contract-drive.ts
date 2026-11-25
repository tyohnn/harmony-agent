import { expect, it } from "vitest";

import { coordinatorIn, makerIn, projectIn } from "./contract-fixtures";
import type { DriveBody, FileAuthor, HiggsBody } from "./drive";
import { driveObjectKey, type DriveBlob } from "./drive-bytes";
import type { Store } from "./store";

/**
 * DB 계약 가운데 조직 드라이브(10단계). `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ DB 는 공간이 그 테넌트의 것인지와 버전이 차례대로 쌓이는지만 지킨다. 누가 어느 공간을 읽고 쓰는지는 도메인의
 *    `canRead` · `canWrite` 가 판정하고, 커널의 드라이브 API 가 그 판정을 지난 것만 DB 에 적는다.
 * ⚠ DB 는 바이트를 들지 않고 바이트의 자리(`DriveBlob`)만 든다. 여기서는 자리를 지어 넘기고, 해시는 글을 16진수로 늘인 흉내다.
 */
const id = (): string => crypto.randomUUID();

const at = (minute: number): string => `2026-11-05T02:${String(minute).padStart(2, "0")}:00.000Z`;

const session: FileAuthor = { type: "session_actor", sessionId: "00000000-0000-4000-8000-0000000000f1", instanceId: "00000000-0000-4000-8000-0000000000f2" };

const person: FileAuthor = { type: "user_actor", userId: "00000000-0000-4000-8000-0000000000f3" };

/** 글 하나의 흉내 해시. 같은 글이면 같고 앞 32바이트가 다르면 다르다 */
const fakeSha = (text: string): string => [...new TextEncoder().encode(`${text}\u0000`)].map((byte) => byte.toString(16).padStart(2, "0")).join("").padEnd(64, "0").slice(0, 64);

/** 글 하나를 버전 하나의 바이트 자리로. 키에는 버전마다 다른 번호가 들어간다 */
const blob = (text: string, mediaType: string = "text/markdown"): DriveBlob => ({
    key: driveObjectKey({ tenantId: "00000000-0000-4000-8000-0000000000aa", spaceId: "00000000-0000-4000-8000-0000000000bb", fileId: id(), versionId: id() }),
    size: new TextEncoder().encode(text).length,
    sha256: fakeSha(text),
    mediaType,
});

/** Higgs 에 둔 바이트의 자리. 해시는 흉내다 */
const higgs = (commit: string, text: string, mediaType: string = "text/csv"): HiggsBody =>
    ({ kind: "higgs", commit, hash: fakeSha(text), size: new TextEncoder().encode(text).length, mediaType });

/** 버전의 몸이 그 글의 자리인가 */
const holds = (body: DriveBody | null | undefined, text: string): boolean => body?.kind === "stored" && body.blob.sha256 === fakeSha(text);

export const driveContract = (ready: () => Promise<Store>, a: string, b: string): void =>
{
    /** 조직 공간 하나를 세우고 그 번호를 돌려준다 */
    const orgSpace = async (store: Store, tenantId: string): Promise<string> => (await store.ensureSpace(tenantId, { id: id(), scope: { kind: "org" }, createdAt: at(0) }))?.id ?? "";

    it("공간은 조직에 하나, 프로젝트마다 하나씩 서고, 다시 세우면 있던 공간을 돌려준다", async () =>
    {
        const store = await ready();
        const team = await projectIn(store, a, "마케팅");
        const project = await store.createProject(a, { createdBy: await makerIn(store, a), id: id(), name: "캠페인", createdAt: at(0), pinned: false, coordinator: await coordinatorIn(store, a) });
        const org = await store.ensureSpace(a, { id: id(), scope: { kind: "org" }, createdAt: at(1) });
        const teamSpace = await store.ensureSpace(a, { id: id(), scope: { kind: "project", projectId: team.id }, createdAt: at(1) });
        const projectSpace = await store.ensureSpace(a, { id: id(), scope: { kind: "project", projectId: project?.id ?? "" }, createdAt: at(1) });

        expect(org).toMatchObject({ tenantId: a, scope: { kind: "org" }, createdAt: at(1) });
        expect(await store.ensureSpace(a, { id: id(), scope: { kind: "org" }, createdAt: at(2) })).toEqual(org);
        expect(await store.ensureSpace(a, { id: id(), scope: { kind: "project", projectId: team.id }, createdAt: at(2) })).toEqual(teamSpace);
        expect(await store.getSpace(a, { kind: "project", projectId: project?.id ?? "" })).toEqual(projectSpace);
        expect(new Set([org?.id, teamSpace?.id, projectSpace?.id]).size).toBe(3);
    });

    it("없는 프로젝트나 다른 테넌트의 프로젝트에는 공간이 서지 않고, 다른 테넌트에서는 그 공간이 없는 것으로 답한다", async () =>
    {
        const store = await ready();
        const theirs = await store.createProject(b, { createdBy: await makerIn(store, b), id: id(), name: "남의 것", createdAt: at(0), pinned: false, coordinator: await coordinatorIn(store, b) });
        const team = await projectIn(store, a, "디자인");

        await store.ensureSpace(a, { id: id(), scope: { kind: "project", projectId: team.id }, createdAt: at(1) });

        expect(await store.ensureSpace(a, { id: id(), scope: { kind: "project", projectId: id() }, createdAt: at(1) })).toBeUndefined();
        expect(await store.ensureSpace(a, { id: id(), scope: { kind: "project", projectId: theirs?.id ?? "" }, createdAt: at(1) })).toBeUndefined();
        expect(await store.getSpace(b, { kind: "project", projectId: team.id })).toBeUndefined();
    });

    it("공간은 번호로도 읽고, 없는 번호와 uuid 꼴이 아닌 번호는 없는 것으로 답한다", async () =>
    {
        const store = await ready();
        const team = await projectIn(store, a, "번호로 읽기");
        const space = await store.ensureSpace(a, { id: id(), scope: { kind: "project", projectId: team.id }, createdAt: at(1) });

        expect(await store.getSpaceById(a, space?.id ?? "")).toEqual(space);
        expect(await store.getSpaceById(a, id())).toBeUndefined();
        expect(await store.getSpaceById(a, "공간")).toBeUndefined();
    });

    it("두 조직: DriveStore.getSpaceById 는 다른 조직의 공간 번호로 읽지 못한다", async () =>
    {
        const store = await ready();
        const team = await projectIn(store, a, "남이 읽기");
        const space = await store.ensureSpace(a, { id: id(), scope: { kind: "project", projectId: team.id }, createdAt: at(1) });

        expect(await store.getSpaceById(b, space?.id ?? "")).toBeUndefined();
        expect(await store.getSpaceById(a, space?.id ?? "")).toMatchObject({ tenantId: a, scope: { kind: "project", projectId: team.id } });
    });

    it("파일을 쓰고 고치고 삭제할 때마다 버전 번호가 하나씩 오르고, 삭제한 파일을 다시 쓰면 번호가 이어지며, 누가 썼는지가 버전에 남는다", async () =>
    {
        const store = await ready();
        const spaceId = await orgSpace(store, a);
        const write = (content: string | null, author: FileAuthor, minute: number) => store.writeDriveFile(a, spaceId, { id: id(), fileId: id(), path: "briefs/가을.md", blob: content === null ? null : blob(content), author, now: at(minute) });

        expect(await write("초안", session, 1)).toMatchObject({ version: 1, operation: "created", body: { kind: "stored", blob: { sha256: fakeSha("초안") } }, author: session, createdAt: at(1) });
        expect(await write("고친 안", person, 2)).toMatchObject({ version: 2, operation: "modified", author: person });
        expect(await write(null, person, 3)).toMatchObject({ version: 3, operation: "deleted", body: null });
        expect(await write("다시 쓴 안", session, 4)).toMatchObject({ version: 4, operation: "created" });
        expect((await store.driveFileVersions(a, spaceId, "briefs/가을.md")).map((version) => [version.version, version.operation, version.author.type]))
            .toEqual([[1, "created", "session_actor"], [2, "modified", "user_actor"], [3, "deleted", "user_actor"], [4, "created", "session_actor"]]);
        expect(await store.readDriveFile(a, spaceId, "briefs/가을.md")).toMatchObject({ version: 4, author: session, updatedAt: at(4) });
        expect(holds((await store.readDriveFile(a, spaceId, "briefs/가을.md"))?.body, "다시 쓴 안")).toBe(true);
    });

    it("파일의 번호는 처음 쓸 때 받은 번호로 서고, 고치고 삭제하고 다시 써도 같은 경로에서는 그대로다. 다른 경로는 다른 번호다", async () =>
    {
        const store = await ready();
        const spaceId = await orgSpace(store, a);
        const first = id();
        const write = (path: string, content: string | null, minute: number) => store.writeDriveFile(a, spaceId, { id: id(), fileId: path === "a.md" && minute === 1 ? first : id(), path, blob: content === null ? null : blob(content), author: person, now: at(minute) });

        await write("a.md", "처음", 1);
        await write("a.md", "고침", 2);
        await write("a.md", null, 3);
        await write("a.md", "다시", 4);
        await write("b.md", "다른 파일", 5);

        expect((await store.driveFileVersions(a, spaceId, "a.md")).map((version) => version.fileId)).toEqual([first, first, first, first]);
        expect((await store.readDriveFile(a, spaceId, "a.md"))?.fileId).toBe(first);
        expect((await store.listDriveFiles(a, spaceId)).map((entry) => entry.fileId === first)).toEqual([true, false]);
    });

    it("버전마다 바이트의 자리(키 · 크기 · 해시 · 형식)를 받은 그대로 들고, 지난 버전의 자리도 내력에 그대로 남는다. 글이 아닌 파일도 같다", async () =>
    {
        const store = await ready();
        const spaceId = await orgSpace(store, a);
        const first = blob("PNG 첫 버전", "image/png");
        const second = blob("PNG 둘째 버전", "image/png");

        await store.writeDriveFile(a, spaceId, { id: id(), fileId: id(), path: "그림/표지.png", blob: first, author: person, now: at(1) });
        await store.writeDriveFile(a, spaceId, { id: id(), fileId: id(), path: "그림/표지.png", blob: second, author: person, now: at(2) });

        expect(await store.readDriveFile(a, spaceId, "그림/표지.png")).toMatchObject({ size: second.size, mediaType: "image/png", body: { kind: "stored", blob: second } });
        expect((await store.driveFileVersions(a, spaceId, "그림/표지.png")).map((version) => version.body)).toEqual([{ kind: "stored", blob: first }, { kind: "stored", blob: second }]);
        expect(await store.listDriveFiles(a, spaceId)).toEqual([{ spaceId, fileId: expect.any(String), path: "그림/표지.png", version: 2, size: second.size, mediaType: "image/png", author: person, updatedAt: at(2) }]);
    });

    it("새로 쓴 버전은 옮길 것이 없다. 옮기기 전의 버전의 목록은 비어 있고, 옮긴 버전이나 없는 버전이나 다른 테넌트의 버전을 옮기라 해도 바꾸지 않는다", async () =>
    {
        const store = await ready();
        const spaceId = await orgSpace(store, a);
        const written = await store.writeDriveFile(a, spaceId, { id: id(), fileId: id(), path: "a.md", blob: blob("버전"), author: person, now: at(1) });
        const versionId = typeof written === "object" ? written.id : "";

        expect(await store.listInlineDriveVersions(a, 10)).toEqual([]);
        expect(await store.moveDriveVersion(a, spaceId, versionId, blob("다른 버전"))).toBe(false);
        expect(await store.moveDriveVersion(a, spaceId, id(), blob("없는 버전"))).toBe(false);
        expect(await store.moveDriveVersion(b, spaceId, versionId, blob("남의 버전"))).toBe(false);
        expect(holds((await store.readDriveFile(a, spaceId, "a.md"))?.body, "버전")).toBe(true);
    });

    it("바뀐 것이 없는 쓰기(같은 해시와 형식, 키는 달라도)는 버전을 쌓지 않고, 기준 버전이 지금 버전과 다른 쓰기는 같은 내용이어도 거절한다. 여럿이 함께 쓰는 공간에서 남의 고침을 덮지 않는다", async () =>
    {
        const store = await ready();
        const spaceId = await orgSpace(store, a);
        const write = (content: string | null, baseVersion?: number) =>
            store.writeDriveFile(a, spaceId, { id: id(), fileId: id(), path: "guide.md", blob: content === null ? null : blob(content), author: person, now: at(5), ...(baseVersion === undefined ? {} : { baseVersion }) });

        expect(await write(null)).toBe("unchanged");
        expect(await write("지침", 0)).toMatchObject({ version: 1 });
        expect(await write("지침")).toBe("unchanged");
        expect(await write("지침", 0)).toBe("conflict");
        expect(await write("고친 지침", 0)).toBe("conflict");
        expect(await write("고친 지침", 1)).toMatchObject({ version: 2 });
        expect((await store.driveFileVersions(a, spaceId, "guide.md")).length).toBe(2);
        expect(await store.writeDriveFile(a, spaceId, { id: id(), fileId: id(), path: "guide.md", blob: blob("고친 지침", "text/plain"), author: person, now: at(6) })).toMatchObject({ version: 3, operation: "modified" });
    });

    it("공간의 목록은 경로 차례이고 내용 없이 버전 번호 · 바이트 수 · 형식 · 마지막에 쓴 이를 주며, 삭제한 파일은 목록에서 빠진다", async () =>
    {
        const store = await ready();
        const spaceId = await orgSpace(store, a);
        const write = (path: string, content: string | null, minute: number) => store.writeDriveFile(a, spaceId, { id: id(), fileId: id(), path, blob: content === null ? null : blob(content), author: person, now: at(minute) });

        await write("b.md", "둘", 1);
        await write("a/c.md", "셋", 2);
        await write("a/c.md", "셋 고침", 3);
        await write("gone.md", "삭제할 것", 4);
        await write("gone.md", null, 5);

        expect(await store.listDriveFiles(a, spaceId)).toEqual([
            { spaceId, fileId: expect.any(String), path: "a/c.md", version: 2, size: 10, mediaType: "text/markdown", author: person, updatedAt: at(3) },
            { spaceId, fileId: expect.any(String), path: "b.md", version: 1, size: 3, mediaType: "text/markdown", author: person, updatedAt: at(1) },
        ]);
    });

    it("한 공간의 파일은 다른 공간과 다른 테넌트에서 보이지 않는다", async () =>
    {
        const store = await ready();
        const team = await projectIn(store, a, "조사");
        const mine = await orgSpace(store, a);
        const other = (await store.ensureSpace(a, { id: id(), scope: { kind: "project", projectId: team.id }, createdAt: at(0) }))?.id ?? "";

        await store.writeDriveFile(a, mine, { id: id(), fileId: id(), path: "a.md", blob: blob("공용"), author: person, now: at(1) });

        expect(await store.listDriveFiles(a, other)).toEqual([]);
        expect(await store.readDriveFile(a, other, "a.md")).toBeUndefined();
        expect(await store.listDriveFiles(b, mine)).toEqual([]);
        expect(await store.readDriveFile(b, mine, "a.md")).toBeUndefined();
        expect(await store.driveFileVersions(b, mine, "a.md")).toEqual([]);
        expect(await store.writeDriveFile(b, mine, { id: id(), fileId: id(), path: "a.md", blob: blob("덮어쓰기"), author: person, now: at(2) })).toBeUndefined();
    });

    it("Higgs 에 둔 버전은 commit · 해시 · 크기 · 형식을 받은 그대로 지금 파일 · 목록 · 내력에 돌려준다", async () =>
    {
        const store = await ready();
        const team = await projectIn(store, a, "Higgs");
        const spaceId = (await store.ensureSpace(a, { id: id(), scope: { kind: "project", projectId: team.id }, createdAt: at(0) }))?.id ?? "";
        const first = higgs("c1", "이름,값\n가,1\n");
        const second = higgs("c2", "이름,값\n가,2\n");

        expect(await store.writeDriveFile(a, spaceId, { id: id(), fileId: id(), path: "표.csv", blob: first, author: session, now: at(1) })).toMatchObject({ version: 1, operation: "created", body: first });
        expect(await store.writeDriveFile(a, spaceId, { id: id(), fileId: id(), path: "표.csv", blob: second, author: session, now: at(2), baseVersion: 1 })).toMatchObject({ version: 2, operation: "modified", body: second });
        expect(await store.readDriveFile(a, spaceId, "표.csv")).toMatchObject({ version: 2, size: second.size, mediaType: "text/csv", body: second });
        expect(await store.listDriveFiles(a, spaceId)).toEqual([{ spaceId, fileId: expect.any(String), path: "표.csv", version: 2, size: second.size, mediaType: "text/csv", author: session, updatedAt: at(2) }]);
        expect((await store.driveFileVersions(a, spaceId, "표.csv")).map((version) => version.body)).toEqual([first, second]);
        expect(await store.writeDriveFile(a, spaceId, { id: id(), fileId: id(), path: "표.csv", blob: null, author: session, now: at(3) })).toMatchObject({ version: 3, operation: "deleted", body: null });
    });

    it("Higgs 의 몸은 해시와 형식이 같으면 다른 commit 이어도 바뀌지 않은 쓰기이고, 바이트 저장소의 몸과는 늘 다르다", async () =>
    {
        const store = await ready();
        const spaceId = await orgSpace(store, a);
        const write = (body: DriveBlob | HiggsBody, minute: number) => store.writeDriveFile(a, spaceId, { id: id(), fileId: id(), path: "표.csv", blob: body, author: person, now: at(minute) });

        expect(await write(higgs("c1", "가"), 1)).toMatchObject({ version: 1 });
        expect(await write(higgs("c2", "가"), 2)).toBe("unchanged");
        expect(await write(higgs("c3", "가", "text/plain"), 3)).toMatchObject({ version: 2 });
        expect(await write(blob("가", "text/plain"), 4)).toMatchObject({ version: 3, body: { kind: "stored" } });
        expect(await write(higgs("c4", "가", "text/plain"), 5)).toMatchObject({ version: 4, body: { kind: "higgs", commit: "c4" } });
        expect((await store.readDriveFile(a, spaceId, "표.csv"))?.body).toEqual(higgs("c4", "가", "text/plain"));
    });

    it("공간의 색인 커서는 처음에 없고, 지금 값과 기대한 값이 같을 때만 바뀌며, 바뀐 값을 공간과 함께 돌려준다", async () =>
    {
        const store = await ready();
        const team = await projectIn(store, a, "색인");
        const scope = { kind: "project", projectId: team.id } as const;
        const space = await store.ensureSpace(a, { id: id(), scope, createdAt: at(0) });
        const spaceId = space?.id ?? "";

        expect(space).not.toHaveProperty("indexedCommit");
        expect(await store.setIndexedCommit(a, spaceId, "c0", "c1")).toBe(false);
        expect(await store.setIndexedCommit(a, spaceId, undefined, "c1")).toBe(true);
        expect((await store.getSpace(a, scope))?.indexedCommit).toBe("c1");
        expect(await store.setIndexedCommit(a, spaceId, undefined, "c2")).toBe(false);
        expect(await store.setIndexedCommit(a, spaceId, "c1", "c2")).toBe(true);
        expect(await store.setIndexedCommit(a, spaceId, "c1", "c3")).toBe(false);
        expect(await store.ensureSpace(a, { id: id(), scope, createdAt: at(1) })).toMatchObject({ id: spaceId, indexedCommit: "c2" });
        expect(await store.setIndexedCommit(a, id(), undefined, "c1")).toBe(false);
    });

    it("두 조직: DriveStore.setIndexedCommit 은 다른 조직의 공간 번호로는 바꾸지 못하고, 그 공간의 커서는 그대로다", async () =>
    {
        const store = await ready();
        const team = await projectIn(store, a, "색인");
        const scope = { kind: "project", projectId: team.id } as const;
        const spaceId = (await store.ensureSpace(a, { id: id(), scope, createdAt: at(0) }))?.id ?? "";

        expect(await store.setIndexedCommit(b, spaceId, undefined, "남의 것")).toBe(false);
        expect(await store.getSpace(a, scope)).not.toHaveProperty("indexedCommit");
        expect(await store.setIndexedCommit(a, spaceId, undefined, "c1")).toBe(true);
        expect(await store.setIndexedCommit(b, spaceId, "c1", "남의 것")).toBe(false);
        expect((await store.getSpace(a, scope))?.indexedCommit).toBe("c1");
        expect(await store.getSpace(b, scope)).toBeUndefined();
    });
};
