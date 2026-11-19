import { expect, it } from "vitest";

import { coordinatorIn, makerIn } from "./contract-fixtures";
import type { FileAuthor, SpaceScope } from "./drive";
import { driveObjectKey, type DriveBlob } from "./drive-bytes";
import type { Store } from "./store";

/**
 * DB 계약 가운데 드라이브 파일의 공유(`docs/decisions/2026-11-05-드라이브의-파일은-공간-하나가-소유하고-다른-공간에-공유한다.md`).
 * `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ DB 는 참조가 맞는지만 지킨다. 그 공간의 지금 파일인지, 공유받는 공간이 그 테넌트의 다른 공간인지, 공유한 사람이 그 테넌트의 사람인지다.
 *    누가 공유할 수 있고 누가 공유받은 파일을 읽는지는 도메인의 `shareVerdict` · `canReadFile` 이 판정한다.
 * ⚠ 파일은 변하지 않는 번호(`fileId`)로 가리킨다. 경로는 DB 가 그 파일의 지금 줄에서 읽어 싣는다.
 */
const id = (): string => crypto.randomUUID();

const at = (minute: number): string => `2026-11-06T03:${String(minute).padStart(2, "0")}:00.000Z`;

const blob = (text: string): DriveBlob => ({
    key: driveObjectKey({ tenantId: "00000000-0000-4000-8000-0000000000aa", spaceId: "00000000-0000-4000-8000-0000000000bb", fileId: id(), versionId: id() }),
    size: new TextEncoder().encode(text).length,
    sha256: [...new TextEncoder().encode(`${text}\u0000`)].map((byte) => byte.toString(16).padStart(2, "0")).join("").padEnd(64, "0").slice(0, 64),
    mediaType: "text/markdown",
});

export const driveShareContract = (ready: () => Promise<Store>, a: string, b: string): void =>
{
    /** 팀 공간 둘(디자인 · 기획)과 프로젝트 공간 하나, 디자인 공간의 파일 하나, 그 테넌트의 사람 하나를 세운다 */
    const stage = async (store: Store, tenantId: string = a) =>
    {
        const person = id();
        const author: FileAuthor = { type: "user_actor", userId: person };

        await store.ensureMember(tenantId, { userId: person, role: "member", name: "서준" });

        const design = await store.createTeam(tenantId, { id: id(), name: "디자인", createdAt: at(0) });
        const planning = await store.createTeam(tenantId, { id: id(), name: "기획", createdAt: at(0) });
        const project = await store.createProject(tenantId, { createdBy: await makerIn(store, tenantId), id: id(), name: "캠페인", createdAt: at(0), pinned: false, teamIds: [design.id, planning.id], originTeamId: design.id, coordinator: await coordinatorIn(store, tenantId) });
        const space = async (scope: SpaceScope): Promise<string> => (await store.ensureSpace(tenantId, { id: id(), scope, createdAt: at(0) }))?.id ?? "";
        const owner = await space({ kind: "team", teamId: design.id });
        const other = await space({ kind: "team", teamId: planning.id });
        const target = await space({ kind: "project", projectId: project?.id ?? "" });
        const written = await store.writeDriveFile(tenantId, owner, { id: id(), fileId: id(), path: "시안/D.md", blob: blob("첫 시안"), author, now: at(1) });
        const fileId = typeof written === "object" ? written.fileId : "";

        return { person, author, owner, other, target, fileId, scopes: { owner: { kind: "team", teamId: design.id }, other: { kind: "team", teamId: planning.id }, target: { kind: "project", projectId: project?.id ?? "" } } as const };
    };

    it("파일을 다른 공간에 공유하면 공유받은 공간의 목록에 주인 공간의 지금 파일과 함께 서고, 그 파일의 공유 목록에도 선다", async () =>
    {
        const store = await ready();
        const { person, owner, target, fileId, scopes } = await stage(store);
        const share = await store.shareDriveFile(a, { id: id(), spaceId: owner, fileId, targetSpaceId: target, access: "view", sharedBy: person, now: at(2) });

        expect(share).toMatchObject({ fileId, spaceId: owner, owner: scopes.owner, path: "시안/D.md", targetSpaceId: target, target: scopes.target, access: "view", sharedBy: person, createdAt: at(2), updatedAt: at(2) });
        expect(await store.listFileShares(a, fileId)).toEqual([share]);
        expect(await store.listSharedInto(a, target)).toEqual([{ share, entry: { spaceId: owner, fileId, path: "시안/D.md", version: 1, size: blob("첫 시안").size, mediaType: "text/markdown", author: { type: "user_actor", userId: person }, updatedAt: at(1) } }]);
        expect(await store.listSharedInto(a, owner)).toEqual([]);
    });

    it("같은 파일을 같은 공간에 다시 공유하면 줄을 더하지 않고 권한 · 공유한 사람 · 바꾼 때만 바꾼다. 한 파일을 여러 공간에 공유할 수 있다", async () =>
    {
        const store = await ready();
        const { person, owner, other, target, fileId } = await stage(store);
        const first = await store.shareDriveFile(a, { id: id(), spaceId: owner, fileId, targetSpaceId: target, access: "view", sharedBy: person, now: at(2) });
        const changed = await store.shareDriveFile(a, { id: id(), spaceId: owner, fileId, targetSpaceId: target, access: "edit", sharedBy: person, now: at(3) });

        await store.shareDriveFile(a, { id: id(), spaceId: owner, fileId, targetSpaceId: other, access: "view", sharedBy: person, now: at(4) });

        expect(changed).toMatchObject({ id: first?.id, access: "edit", createdAt: at(2), updatedAt: at(3) });
        expect((await store.listFileShares(a, fileId)).map((share) => [share.targetSpaceId, share.access])).toEqual([[target, "edit"], [other, "view"]]);
    });

    it("공유를 거두면 공유받은 공간의 목록과 파일의 공유 목록에서 빠지고, 없는 공유를 거두면 false 다", async () =>
    {
        const store = await ready();
        const { person, owner, target, fileId } = await stage(store);

        await store.shareDriveFile(a, { id: id(), spaceId: owner, fileId, targetSpaceId: target, access: "view", sharedBy: person, now: at(2) });

        expect(await store.unshareDriveFile(a, fileId, target)).toBe(true);
        expect(await store.unshareDriveFile(a, fileId, target)).toBe(false);
        expect(await store.listSharedInto(a, target)).toEqual([]);
        expect(await store.listFileShares(a, fileId)).toEqual([]);
    });

    it("주인 공간 자신, 그 공간의 지금 파일이 아닌 번호, 그 테넌트에 없는 공간, 그 테넌트의 사람이 아닌 이로는 공유하지 않는다", async () =>
    {
        const store = await ready();
        const { person, owner, other, target, fileId } = await stage(store);
        const theirs = await stage(store, b);
        const share = (change: Partial<{ spaceId: string; fileId: string; targetSpaceId: string; sharedBy: string }>) =>
            store.shareDriveFile(a, { id: id(), spaceId: owner, fileId, targetSpaceId: target, access: "view", sharedBy: person, now: at(2), ...change });

        expect(await share({ targetSpaceId: owner })).toBeUndefined();
        expect(await share({ fileId: id() })).toBeUndefined();
        expect(await share({ spaceId: other })).toBeUndefined();
        expect(await share({ targetSpaceId: theirs.target })).toBeUndefined();
        expect(await share({ sharedBy: theirs.person })).toBeUndefined();
        expect(await store.shareDriveFile(a, { id: id(), spaceId: theirs.owner, fileId: theirs.fileId, targetSpaceId: target, access: "view", sharedBy: person, now: at(2) })).toBeUndefined();
        expect(await store.listFileShares(a, fileId)).toEqual([]);
    });

    it("파일을 삭제하면 그 파일의 공유도 함께 거둔다. 같은 경로에 다시 써서 번호가 같아도 공유는 되살아나지 않는다", async () =>
    {
        const store = await ready();
        const { person, author, owner, target, fileId } = await stage(store);

        await store.shareDriveFile(a, { id: id(), spaceId: owner, fileId, targetSpaceId: target, access: "edit", sharedBy: person, now: at(2) });
        await store.writeDriveFile(a, owner, { id: id(), fileId: id(), path: "시안/D.md", blob: null, author, now: at(3) });

        expect(await store.listSharedInto(a, target)).toEqual([]);

        const again = await store.writeDriveFile(a, owner, { id: id(), fileId: id(), path: "시안/D.md", blob: blob("다시 쓴 시안"), author, now: at(4) });

        expect(typeof again === "object" ? again.fileId : "").toBe(fileId);
        expect(await store.listFileShares(a, fileId)).toEqual([]);
        expect(await store.listSharedInto(a, target)).toEqual([]);
    });

    it("공유받은 공간의 목록은 주인 공간의 지금 버전을 따른다. 주인 공간에서 고치면 버전 번호와 크기가 함께 바뀐다", async () =>
    {
        const store = await ready();
        const { person, author, owner, target, fileId } = await stage(store);

        await store.shareDriveFile(a, { id: id(), spaceId: owner, fileId, targetSpaceId: target, access: "view", sharedBy: person, now: at(2) });
        await store.writeDriveFile(a, owner, { id: id(), fileId: id(), path: "시안/D.md", blob: blob("고친 시안이에요"), author, now: at(5) });

        expect((await store.listSharedInto(a, target)).map(({ entry }) => [entry.version, entry.size, entry.updatedAt])).toEqual([[2, blob("고친 시안이에요").size, at(5)]]);
    });

    it("공유는 다른 테넌트에서 보이지 않고, 다른 테넌트에서는 거두지도 못한다", async () =>
    {
        const store = await ready();
        const { person, owner, target, fileId } = await stage(store);

        await store.shareDriveFile(a, { id: id(), spaceId: owner, fileId, targetSpaceId: target, access: "view", sharedBy: person, now: at(2) });

        expect(await store.listFileShares(b, fileId)).toEqual([]);
        expect(await store.listSharedInto(b, target)).toEqual([]);
        expect(await store.unshareDriveFile(b, fileId, target)).toBe(false);
        expect((await store.listFileShares(a, fileId)).length).toBe(1);
    });
};
