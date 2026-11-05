import { expect, it } from "vitest";

import type { FileAuthor } from "./drive";
import type { Store } from "./store";

/**
 * 장부 계약 가운데 조직 드라이브(10단계). `storeContract` 가 같은 묶음 안에서 부른다.
 *
 * ⚠ 장부는 공간이 그 테넌트의 것인지와 판이 차례대로 쌓이는지만 지킨다. 누가 어느 공간을 읽고 쓰는지는 도메인의
 *    `canRead` · `canWrite` 가 판정하고, 커널의 드라이브 API 가 그 판정을 지난 것만 장부에 적는다.
 */
const id = (): string => crypto.randomUUID();

const at = (minute: number): string => `2026-11-05T02:${String(minute).padStart(2, "0")}:00.000Z`;

const session: FileAuthor = { type: "session_actor", sessionId: "00000000-0000-4000-8000-0000000000f1", instanceId: "00000000-0000-4000-8000-0000000000f2" };

const person: FileAuthor = { type: "user_actor", userId: "00000000-0000-4000-8000-0000000000f3" };

export const driveContract = (ready: () => Promise<Store>, a: string, b: string): void =>
{
    /** 조직 공간 하나를 세우고 그 번호를 돌려준다 */
    const orgSpace = async (store: Store, tenantId: string): Promise<string> => (await store.ensureSpace(tenantId, { id: id(), scope: { kind: "org" }, createdAt: at(0) }))?.id ?? "";

    it("공간은 조직에 하나, 팀과 프로젝트마다 하나씩 서고, 다시 세우면 있던 공간을 돌려준다", async () =>
    {
        const store = await ready();
        const team = await store.createTeam(a, { id: id(), name: "마케팅", createdAt: at(0) });
        const project = await store.createProject(a, { id: id(), name: "캠페인", createdAt: at(0), pinned: false, teamIds: [team.id], originTeamId: team.id });
        const org = await store.ensureSpace(a, { id: id(), scope: { kind: "org" }, createdAt: at(1) });
        const teamSpace = await store.ensureSpace(a, { id: id(), scope: { kind: "team", teamId: team.id }, createdAt: at(1) });
        const projectSpace = await store.ensureSpace(a, { id: id(), scope: { kind: "project", projectId: project?.id ?? "" }, createdAt: at(1) });

        expect(org).toMatchObject({ tenantId: a, scope: { kind: "org" }, createdAt: at(1) });
        expect(await store.ensureSpace(a, { id: id(), scope: { kind: "org" }, createdAt: at(2) })).toEqual(org);
        expect(await store.ensureSpace(a, { id: id(), scope: { kind: "team", teamId: team.id }, createdAt: at(2) })).toEqual(teamSpace);
        expect(await store.getSpace(a, { kind: "project", projectId: project?.id ?? "" })).toEqual(projectSpace);
        expect(new Set([org?.id, teamSpace?.id, projectSpace?.id]).size).toBe(3);
    });

    it("없는 팀이나 다른 테넌트의 프로젝트에는 공간이 서지 않고, 다른 테넌트에서는 그 공간이 없는 것으로 답한다", async () =>
    {
        const store = await ready();
        const theirs = await store.createProject(b, { id: id(), name: "남의 것", createdAt: at(0), pinned: false });
        const team = await store.createTeam(a, { id: id(), name: "디자인", createdAt: at(0) });

        await store.ensureSpace(a, { id: id(), scope: { kind: "team", teamId: team.id }, createdAt: at(1) });

        expect(await store.ensureSpace(a, { id: id(), scope: { kind: "team", teamId: id() }, createdAt: at(1) })).toBeUndefined();
        expect(await store.ensureSpace(a, { id: id(), scope: { kind: "project", projectId: theirs?.id ?? "" }, createdAt: at(1) })).toBeUndefined();
        expect(await store.getSpace(b, { kind: "team", teamId: team.id })).toBeUndefined();
    });

    it("파일을 쓰고 고치고 지울 때마다 판 번호가 하나씩 오르고, 지운 파일을 다시 쓰면 번호가 이어지며, 누가 썼는지가 판에 남는다", async () =>
    {
        const store = await ready();
        const spaceId = await orgSpace(store, a);
        const write = (content: string | null, author: FileAuthor, minute: number) => store.writeDriveFile(a, spaceId, { id: id(), path: "briefs/가을.md", content, author, now: at(minute) });

        expect(await write("초안", session, 1)).toMatchObject({ version: 1, operation: "created", content: "초안", author: session, createdAt: at(1) });
        expect(await write("고친 안", person, 2)).toMatchObject({ version: 2, operation: "modified", author: person });
        expect(await write(null, person, 3)).toMatchObject({ version: 3, operation: "deleted", content: null });
        expect(await write("다시 쓴 안", session, 4)).toMatchObject({ version: 4, operation: "created" });
        expect((await store.driveFileVersions(a, spaceId, "briefs/가을.md")).map((version) => [version.version, version.operation, version.author.type]))
            .toEqual([[1, "created", "session_actor"], [2, "modified", "user_actor"], [3, "deleted", "user_actor"], [4, "created", "session_actor"]]);
        expect(await store.readDriveFile(a, spaceId, "briefs/가을.md")).toMatchObject({ content: "다시 쓴 안", version: 4, author: session, updatedAt: at(4) });
    });

    it("바뀐 것이 없는 쓰기는 판을 쌓지 않고, 기준 판이 지금 판과 다른 쓰기는 같은 내용이어도 거절한다. 여럿이 함께 쓰는 공간에서 남의 고침을 덮지 않는다", async () =>
    {
        const store = await ready();
        const spaceId = await orgSpace(store, a);
        const write = (content: string | null, baseVersion?: number) =>
            store.writeDriveFile(a, spaceId, { id: id(), path: "guide.md", content, author: person, now: at(5), ...(baseVersion === undefined ? {} : { baseVersion }) });

        expect(await write(null)).toBe("unchanged");
        expect(await write("지침", 0)).toMatchObject({ version: 1 });
        expect(await write("지침")).toBe("unchanged");
        expect(await write("지침", 0)).toBe("conflict");
        expect(await write("고친 지침", 0)).toBe("conflict");
        expect(await write("고친 지침", 1)).toMatchObject({ version: 2 });
        expect((await store.driveFileVersions(a, spaceId, "guide.md")).length).toBe(2);
    });

    it("공간의 목록은 경로 차례이고 내용 없이 판 번호 · 바이트 수 · 마지막에 쓴 이를 주며, 지운 파일은 목록에서 빠진다", async () =>
    {
        const store = await ready();
        const spaceId = await orgSpace(store, a);
        const write = (path: string, content: string | null, minute: number) => store.writeDriveFile(a, spaceId, { id: id(), path, content, author: person, now: at(minute) });

        await write("b.md", "둘", 1);
        await write("a/c.md", "셋", 2);
        await write("a/c.md", "셋 고침", 3);
        await write("gone.md", "지울 것", 4);
        await write("gone.md", null, 5);

        expect(await store.listDriveFiles(a, spaceId)).toEqual([
            { spaceId, path: "a/c.md", version: 2, size: 10, author: person, updatedAt: at(3) },
            { spaceId, path: "b.md", version: 1, size: 3, author: person, updatedAt: at(1) },
        ]);
    });

    it("한 공간의 파일은 다른 공간과 다른 테넌트에서 보이지 않는다", async () =>
    {
        const store = await ready();
        const team = await store.createTeam(a, { id: id(), name: "조사", createdAt: at(0) });
        const mine = await orgSpace(store, a);
        const other = (await store.ensureSpace(a, { id: id(), scope: { kind: "team", teamId: team.id }, createdAt: at(0) }))?.id ?? "";

        await store.writeDriveFile(a, mine, { id: id(), path: "a.md", content: "공용", author: person, now: at(1) });

        expect(await store.listDriveFiles(a, other)).toEqual([]);
        expect(await store.readDriveFile(a, other, "a.md")).toBeUndefined();
        expect(await store.listDriveFiles(b, mine)).toEqual([]);
        expect(await store.readDriveFile(b, mine, "a.md")).toBeUndefined();
        expect(await store.driveFileVersions(b, mine, "a.md")).toEqual([]);
        expect(await store.writeDriveFile(b, mine, { id: id(), path: "a.md", content: "덮어쓰기", author: person, now: at(2) })).toBeUndefined();
    });
};
