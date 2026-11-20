import { expect, it } from "vitest";

import { coordinatorIn } from "./contract-fixtures";
import type { FileAuthor } from "./drive";
import { driveObjectKey, type DriveBlob } from "./drive-bytes";
import type { Store } from "./store";

/**
 * DB 계약 가운데 메모리를 담는 공간(2026-11-06). 에이전트 공간은 고용한 에이전트마다 하나, DM 공간은 (사람, 고용한 에이전트)마다 하나이고, 메모리 파일의
 * frontmatter(`name` · `description`)는 드라이브 파일 줄의 `meta` 칸에 적혀 목록이 바이트 저장소를 열지 않고 나온다.
 *
 * ⚠ DB 는 참조(그 테넌트의 고용한 에이전트 · 사람)와 꼴만 지킨다. 누가 읽고 쓰는지는 도메인의 `canRead` · `canWrite` 가 판정한다.
 */
const id = (): string => crypto.randomUUID();

const at = (minute: number): string => `2026-11-06T03:${String(minute).padStart(2, "0")}:00.000Z`;

const author: FileAuthor = { type: "user_actor", userId: "00000000-0000-4000-8000-0000000000f3" };

const blob = (text: string): DriveBlob => ({
    key: driveObjectKey({ tenantId: "00000000-0000-4000-8000-0000000000aa", spaceId: "00000000-0000-4000-8000-0000000000bb", fileId: id(), versionId: id() }),
    size: new TextEncoder().encode(text).length,
    sha256: [...new TextEncoder().encode(`${text}\u0000`)].map((byte) => byte.toString(16).padStart(2, "0")).join("").padEnd(64, "0").slice(0, 64),
    mediaType: "text/markdown",
});

export const memorySpaceContract = (ready: () => Promise<Store>, a: string, b: string): void =>
{
    it("에이전트 공간은 고용한 에이전트마다 하나, DM 공간은 사람과 고용한 에이전트마다 하나 서고, 다시 세우면 있던 공간을 돌려준다", async () =>
    {
        const store = await ready();
        const copy = await coordinatorIn(store, a, "카피");
        const draw = await coordinatorIn(store, a, "그림");
        const minji = id();
        const seojun = id();

        await store.ensureMember(a, { userId: minji, role: "member" });
        await store.ensureMember(a, { userId: seojun, role: "member" });

        const home = await store.ensureSpace(a, { id: id(), scope: { kind: "agent", instanceId: copy.instanceId }, createdAt: at(1) });
        const dm = await store.ensureSpace(a, { id: id(), scope: { kind: "dm", instanceId: copy.instanceId, userId: minji }, createdAt: at(1) });
        const other = await store.ensureSpace(a, { id: id(), scope: { kind: "dm", instanceId: copy.instanceId, userId: seojun }, createdAt: at(1) });
        const drawHome = await store.ensureSpace(a, { id: id(), scope: { kind: "agent", instanceId: draw.instanceId }, createdAt: at(1) });

        expect(home).toMatchObject({ tenantId: a, scope: { kind: "agent", instanceId: copy.instanceId } });
        expect(dm).toMatchObject({ tenantId: a, scope: { kind: "dm", instanceId: copy.instanceId, userId: minji } });
        expect(await store.ensureSpace(a, { id: id(), scope: { kind: "agent", instanceId: copy.instanceId }, createdAt: at(2) })).toEqual(home);
        expect(await store.getSpace(a, { kind: "dm", instanceId: copy.instanceId, userId: minji })).toEqual(dm);
        expect(new Set([home?.id, dm?.id, other?.id, drawHome?.id]).size).toBe(4);
    });

    it("없는 에이전트 · 조직의 사람이 아닌 이 · 다른 테넌트의 고용한 에이전트에는 에이전트 · DM 공간이 서지 않고, 다른 테넌트에서는 없는 공간이다", async () =>
    {
        const store = await ready();
        const copy = await coordinatorIn(store, a, "카피");
        const minji = id();

        await store.ensureMember(a, { userId: minji, role: "member" });

        expect(await store.ensureSpace(a, { id: id(), scope: { kind: "agent", instanceId: id() }, createdAt: at(1) })).toBeUndefined();
        expect(await store.ensureSpace(a, { id: id(), scope: { kind: "dm", instanceId: copy.instanceId, userId: id() }, createdAt: at(1) })).toBeUndefined();
        expect(await store.ensureSpace(b, { id: id(), scope: { kind: "agent", instanceId: copy.instanceId }, createdAt: at(1) })).toBeUndefined();

        await store.ensureSpace(a, { id: id(), scope: { kind: "dm", instanceId: copy.instanceId, userId: minji }, createdAt: at(1) });

        expect(await store.getSpace(b, { kind: "dm", instanceId: copy.instanceId, userId: minji })).toBeUndefined();
    });

    it("조직에서 뺀 사람의 DM 공간은 서지 않는다(보안 리뷰 2026-11-06)", async () =>
    {
        const store = await ready();
        const copy = await coordinatorIn(store, a, "카피");
        const gone = id();

        await store.ensureMember(a, { userId: gone, role: "member" });
        await store.removeMember(a, gone, at(1));

        expect(await store.ensureSpace(a, { id: id(), scope: { kind: "dm", instanceId: copy.instanceId, userId: gone }, createdAt: at(2) })).toBeUndefined();
    });

    it("메모리 파일을 쓸 때 준 frontmatter 는 파일 줄의 meta 에 적혀 목록과 읽기에 실리고, 주지 않으면 meta 가 없다", async () =>
    {
        const store = await ready();
        const copy = await coordinatorIn(store, a, "카피");
        const space = (await store.ensureSpace(a, { id: id(), scope: { kind: "agent", instanceId: copy.instanceId }, createdAt: at(1) }))?.id ?? "";

        await store.writeDriveFile(a, space, { id: id(), fileId: id(), path: "memory/tone.md", blob: blob("tone"), author, now: at(2), meta: { name: "말투", description: "보고서의 말투" } });
        await store.writeDriveFile(a, space, { id: id(), fileId: id(), path: "memory/MEMORY.md", blob: blob("index"), author, now: at(2) });

        const listed = await store.listDriveFiles(a, space);

        expect(listed.find((entry) => entry.path === "memory/tone.md")?.meta).toEqual({ name: "말투", description: "보고서의 말투" });
        expect(listed.find((entry) => entry.path === "memory/MEMORY.md")?.meta).toBeUndefined();
        expect((await store.readDriveFile(a, space, "memory/tone.md"))?.meta).toEqual({ name: "말투", description: "보고서의 말투" });
    });

    it("새 버전은 그 버전의 meta 로 바꾸고, 나중에 적는 meta 는 그 버전이 지금 버전일 때만 적는다", async () =>
    {
        const store = await ready();
        const copy = await coordinatorIn(store, a, "카피");
        const space = (await store.ensureSpace(a, { id: id(), scope: { kind: "agent", instanceId: copy.instanceId }, createdAt: at(1) }))?.id ?? "";

        await store.writeDriveFile(a, space, { id: id(), fileId: id(), path: "memory/tone.md", blob: blob("v1"), author, now: at(2), meta: { name: "말투" } });
        await store.writeDriveFile(a, space, { id: id(), fileId: id(), path: "memory/tone.md", blob: blob("v2"), author, now: at(3) });

        expect((await store.readDriveFile(a, space, "memory/tone.md"))?.meta).toBeUndefined();
        expect(await store.setDriveFileMeta(a, space, "memory/tone.md", 1, { name: "옛 버전" })).toBe(false);
        expect(await store.setDriveFileMeta(a, space, "memory/tone.md", 2, { name: "말투", description: "새 버전" })).toBe(true);
        expect((await store.readDriveFile(a, space, "memory/tone.md"))?.meta).toEqual({ name: "말투", description: "새 버전" });
        expect(await store.setDriveFileMeta(b, space, "memory/tone.md", 2, { name: "남의 조직" })).toBe(false);
    });
};
