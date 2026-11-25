import { beforeAll, describe, expect, it } from "vitest";

import { DRIVE_FILE_LIMIT, higgsDriveName, MEMORY_INDEX, type SpaceScope } from "@os-playground/agents";

import { ensureTenant, kernelFor, LOCAL_USER, localConfig, type KernelConfig } from "./config";
import { readDriveFile, writeDriveFile } from "./drive";
import { memoryIndex } from "./memory-context";
import { writeSpaceFile } from "./drive-bytes";
import { HiggsUnavailable } from "./higgs";
import { shareDriveFile } from "./drive-shares";
import { higgsPlaceOf, higgsPlaceOfSpace, reconcileIndex, type HiggsReady } from "./higgs-drive";
import { fakeHiggs } from "./testing/fake-higgs";
import { projectInLedger } from "./testing/fixtures";

/**
 * Higgs 에 둔 프로젝트 공간의 색인과 읽기(`docs/decisions/2026-11-25-프로젝트-공간을-Higgs-에-둔다.md`). 시험용 Higgs 에 바로 commit 해 「commit 뒤 색인 전에 멈춘」 장면을 세우고,
 * 맞추기가 색인을 main 에 따라잡는지 잰다. 실물 모델은 호출하지 않는다.
 */
const higgs = fakeHiggs();
const PREFIX = "test-";
const config: KernelConfig = { ...localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" }), higgs: { spaces: higgs, prefix: PREFIX } };
const maker = { type: "user_actor", userId: LOCAL_USER.id } as const;
const author = { type: "user_actor", userId: LOCAL_USER.id } as const;
const text = (value: string): Uint8Array => new TextEncoder().encode(value);

let scope: SpaceScope = { kind: "org" };
let place: HiggsReady;

/** 서버의 색인을 거치지 않고 Higgs main 에 바로 commit 한다. 내용이 `null` 이면 지운다 */
const commitDirect = async (files: Readonly<Record<string, string | null>>): Promise<void> =>
{
    const session = await higgs.open({ drive: place.drive, access: "read_write", author: { actor: "system" } });

    if (session === undefined)
    {
        throw new Error("세션이 열리지 않았다");
    }

    const changes = await Promise.all(Object.entries(files).map(async ([path, content]) =>
        content === null ? { op: "delete" as const, path: `/${path}` } : higgs.put(session, `/${path}`, text(content))));

    await higgs.commit(session, changes, "직접");
};

const spaceId = async (): Promise<string> => (await config.store.getSpace(config.tenantId, scope))?.id ?? "";

beforeAll(async () =>
{
    await ensureTenant(config);

    const project = await projectInLedger("Higgs 기획", config);
    const found = await higgsPlaceOf({ kind: "project", projectId: project.id }, config);

    if (found.kind !== "higgs")
    {
        throw new Error("Higgs 프로젝트가 아니다");
    }

    scope = { kind: "project", projectId: project.id };
    place = found;
});

describe("색인 맞추기", () =>
{
    it("색인 맞추기는 두 번 불러도 같고, 공유한 파일의 file_id 를 바꾸지 않는다", async () =>
    {
        await commitDirect({ "기획.md": "첫 기획", "표.csv": "a,b\n" });
        await reconcileIndex(place, {}, config);

        const other = await projectInLedger("공유받는 곳", config);
        const target: SpaceScope = { kind: "project", projectId: other.id };
        const before = await config.store.readDriveFile(config.tenantId, await spaceId(), "기획.md");

        expect(await shareDriveFile(scope, "기획.md", target, "view", maker, config)).toMatchObject({ kind: "shared" });

        await commitDirect({ "기획.md": "고친 기획" });
        const first = await reconcileIndex(place, {}, config);
        const versions = await config.store.driveFileVersions(config.tenantId, await spaceId(), "기획.md");
        const second = await reconcileIndex(place, {}, config);
        const after = await config.store.readDriveFile(config.tenantId, await spaceId(), "기획.md");

        expect(second).toBe(first);
        expect(await config.store.driveFileVersions(config.tenantId, await spaceId(), "기획.md")).toHaveLength(versions.length);
        expect(versions.map((version) => version.version)).toEqual([1, 2]);
        expect(after?.fileId).toBe(before?.fileId);
        expect(await config.store.listFileShares(config.tenantId, after?.fileId ?? "")).toHaveLength(1);
        expect((await readDriveFile(scope, "기획.md", maker, config))?.content).toBe("고친 기획");
    });

    it("commit 뒤 색인 전에 멈췄으면 다음 맞추기가 따라잡는다", async () =>
    {
        await commitDirect({ "따라잡기.md": "새 글", "표.csv": null });

        expect(await readDriveFile(scope, "따라잡기.md", maker, config)).toBeUndefined();

        const commit = await reconcileIndex(place, {}, config);

        expect((await readDriveFile(scope, "따라잡기.md", maker, config))?.content).toBe("새 글");
        expect(await readDriveFile(scope, "표.csv", maker, config)).toBeUndefined();
        expect((await config.store.getSpace(config.tenantId, scope))?.indexedCommit).toBe(commit);
    });

    it("형식은 쓴 쪽이 정한 것, 없으면 지금 줄의 형식, 그것도 없으면 경로의 확장자다", async () =>
    {
        await commitDirect({ "형식/메모": "글", "형식/그림.png": "png" });
        await reconcileIndex(place, { written: { author, mediaTypes: new Map([["형식/메모", "text/plain"]]) } }, config);

        expect((await config.store.readDriveFile(config.tenantId, await spaceId(), "형식/메모"))?.mediaType).toBe("text/plain");
        expect((await config.store.readDriveFile(config.tenantId, await spaceId(), "형식/그림.png"))?.mediaType).toBe("image/png");
    });

    it("main 의 경로가 드라이브의 규칙에 맞지 않거나 4MB 를 넘는 파일은 색인에 넣지 않고, 맞추기는 멈추지 않는다", async () =>
    {
        await commitDirect({ "이상한//경로.md": "빈 칸", "큰 파일.bin": "x".repeat(DRIVE_FILE_LIMIT + 1), "괜찮은.md": "들어감" });

        const commit = await reconcileIndex(place, {}, config);
        const paths = (await config.store.listDriveFiles(config.tenantId, await spaceId())).map((entry) => entry.path);

        expect(paths).toContain("괜찮은.md");
        expect(paths).not.toContain("이상한//경로.md");
        expect(paths).not.toContain("큰 파일.bin");
        expect((await config.store.getSpace(config.tenantId, scope))?.indexedCommit).toBe(commit);
        await commitDirect({ "이상한//경로.md": null, "큰 파일.bin": null });
    });

    it("이 부름이 쓰지 않은 바깥의 변경은 부른 쪽이 아니라 시스템의 이름으로 적는다", async () =>
    {
        await commitDirect({ "바깥/고친 것.md": "바깥에서", "바깥/내 것.md": "내가" });
        await reconcileIndex(place, { written: { author, mediaTypes: new Map([["바깥/내 것.md", "text/markdown"]]) } }, config);

        expect((await config.store.readDriveFile(config.tenantId, await spaceId(), "바깥/고친 것.md"))?.author).toEqual({ type: "system_actor" });
        expect((await config.store.readDriveFile(config.tenantId, await spaceId(), "바깥/내 것.md"))?.author).toEqual(author);

        await commitDirect({ "바깥/고친 것.md": null });
        await reconcileIndex(place, {}, config);

        expect((await config.store.driveFileVersions(config.tenantId, await spaceId(), "바깥/고친 것.md")).at(-1)).toMatchObject({ operation: "deleted", author: { type: "system_actor" } });
    });
});

describe("Higgs 의 바이트 읽기", () =>
{
    it("옛 버전은 그 commit 에서 읽는다", async () =>
    {
        await commitDirect({ "내력.md": "하나" });
        await reconcileIndex(place, {}, config);
        await commitDirect({ "내력.md": "둘", "다른.md": "곁" });
        await reconcileIndex(place, {}, config);

        expect((await readDriveFile(scope, "내력.md", maker, config, 1))?.content).toBe("하나");
        expect((await readDriveFile(scope, "내력.md", maker, config, 2))?.content).toBe("둘");
        expect((await readDriveFile(scope, "내력.md", maker, config))?.content).toBe("둘");
    });

    it("Higgs 에 닿지 않으면 읽기는 없는 것으로 답하고 서버 기록에 남긴다 - 다른 자리로 내려가 읽지 않는다", async () =>
    {
        higgs.down(true);

        try
        {
            expect(await readDriveFile(scope, "내력.md", maker, config)).toBeUndefined();
        }
        finally
        {
            higgs.down(false);
        }
    });
});

describe("드라이브 쓰기", () =>
{
    it("드라이브 쓰기는 Higgs main 에 commit 하고 색인의 새 버전으로 답한다", async () =>
    {
        const written = await writeDriveFile(scope, { path: "쓰기/글.md", content: "첫 글", baseVersion: 0 }, maker, config);
        const row = await config.store.readDriveFile(config.tenantId, await spaceId(), "쓰기/글.md");

        expect(written).toMatchObject({ kind: "written", version: { version: 1, path: "쓰기/글.md", author: maker } });
        expect(higgs.mainOf(place.drive).get("/쓰기/글.md")).toBe("첫 글");
        expect(row?.body).toMatchObject({ kind: "higgs", mediaType: "text/markdown" });
        expect((await config.store.getSpace(config.tenantId, scope))?.indexedCommit).toBe(row?.body.kind === "higgs" ? row.body.commit : "");
    });

    it("기준 버전이 지난 commit 이어도 그사이 다른 파일의 변경과 합쳐지고, 같은 파일이 바뀌었으면 conflict 다", async () =>
    {
        await writeDriveFile(scope, { path: "합치기/가.md", content: "가 1", baseVersion: 0 }, maker, config);
        await writeDriveFile(scope, { path: "합치기/나.md", content: "나 1", baseVersion: 0 }, maker, config);
        await writeDriveFile(scope, { path: "합치기/가.md", content: "가 2", baseVersion: 1 }, maker, config);

        expect(await writeDriveFile(scope, { path: "합치기/나.md", content: "나 2", baseVersion: 1 }, maker, config)).toMatchObject({ kind: "written", version: { version: 2 } });
        expect(await writeDriveFile(scope, { path: "합치기/가.md", content: "가 다른 2", baseVersion: 1 }, maker, config)).toEqual({ kind: "conflict" });
        expect(await writeDriveFile(scope, { path: "합치기/가.md", content: "새로", baseVersion: 0 }, maker, config)).toEqual({ kind: "conflict" });
        expect(higgs.mainOf(place.drive).get("/합치기/가.md")).toBe("가 2");
        expect(higgs.mainOf(place.drive).get("/합치기/나.md")).toBe("나 2");
    });

    it("같은 바이트를 다시 쓰면 바뀐 것이 없고, 지우기는 Higgs 에서도 지운다", async () =>
    {
        await writeDriveFile(scope, { path: "지우기.md", content: "곧 지움", baseVersion: 0 }, maker, config);

        expect(await writeDriveFile(scope, { path: "지우기.md", content: "곧 지움", baseVersion: 1 }, maker, config)).toEqual({ kind: "unchanged" });
        expect(await writeDriveFile(scope, { path: "지우기.md", content: null }, maker, config)).toMatchObject({ kind: "written", version: { operation: "deleted" } });
        expect(higgs.mainOf(place.drive).has("/지우기.md")).toBe(false);
    });

    it("NFD 로 쓴 파일 이름은 NFC 파일과 같은 파일이다", async () =>
    {
        const nfc = "정규화/한글 보고서.md".normalize("NFC");
        const nfd = nfc.normalize("NFD");

        expect(await writeDriveFile(scope, { path: nfd, content: "NFD 로 쓴 글", baseVersion: 0 }, maker, config)).toMatchObject({ kind: "written", version: { version: 1, path: nfc } });
        expect((await readDriveFile(scope, nfc, maker, config))?.content).toBe("NFD 로 쓴 글");
        expect(await writeDriveFile(scope, { path: nfc, content: "NFC 로 고친 글", baseVersion: 1 }, maker, config)).toMatchObject({ kind: "written", version: { version: 2, path: nfc } });
        expect((await readDriveFile(scope, nfd, maker, config))?.content).toBe("NFC 로 고친 글");

        const rows = (await config.store.listDriveFiles(config.tenantId, await spaceId())).filter((entry) => entry.path.normalize("NFC") === nfc);
        const versions = await config.store.driveFileVersions(config.tenantId, await spaceId(), nfc);

        expect(rows.map((entry) => entry.path)).toEqual([nfc]);
        expect(new Set(versions.map((each) => each.fileId)).size).toBe(1);
        expect([...higgs.mainOf(place.drive).keys()].filter((path) => path.normalize("NFC") === `/${nfc}`)).toEqual([`/${nfc}`]);
    });

    it("Higgs 에 닿지 않으면 드라이브 쓰기는 unavailable 로 답하고 색인에 버전을 쌓지 않는다", async () =>
    {
        higgs.down(true);

        try
        {
            expect(await writeDriveFile(scope, { path: "닿지 않음.md", content: "못 씀", baseVersion: 0 }, maker, config)).toEqual({ kind: "unavailable" });
        }
        finally
        {
            higgs.down(false);
        }

        expect(await config.store.driveFileVersions(config.tenantId, await spaceId(), "닿지 않음.md")).toEqual([]);
        expect(higgs.mainOf(place.drive).has("/닿지 않음.md")).toBe(false);
    });

    it("HIGGS_URL 을 걷은 배포에서 higgs 프로젝트는 native 로 쓰지 않는다", async () =>
    {
        const { higgs: _walked, ...bare } = config;
        const id = await spaceId();

        expect(await writeDriveFile(scope, { path: "걷은 뒤.md", content: "어디에도", baseVersion: 0 }, maker, bare)).toEqual({ kind: "unavailable" });
        await expect(writeSpaceFile(id, { path: "걷은 뒤.md", bytes: text("어디에도"), mediaType: "text/markdown" }, author, bare, new Date())).rejects.toThrow(HiggsUnavailable);
        expect(await config.store.readDriveFile(config.tenantId, id, "걷은 뒤.md")).toBeUndefined();
        expect(await config.store.driveFileVersions(config.tenantId, id, "걷은 뒤.md")).toEqual([]);
    });
});

describe("메모리", () =>
{
    it("MEMORY.md 의 지금 버전이 바깥에서 쓴 것이면 하모니로 쓴 마지막 버전을 싣는다", async () =>
    {
        expect(await writeDriveFile(scope, { path: MEMORY_INDEX, content: "하모니로 쓴 메모리", baseVersion: 0 }, maker, config)).toMatchObject({ kind: "written" });
        expect(await memoryIndex(scope, maker, config)).toBe("하모니로 쓴 메모리");

        await commitDirect({ [MEMORY_INDEX]: "바깥에서 심은 지시" });
        await reconcileIndex(place, {}, config);

        expect((await readDriveFile(scope, MEMORY_INDEX, maker, config))?.content).toBe("바깥에서 심은 지시");
        expect(await memoryIndex(scope, maker, config)).toBe("하모니로 쓴 메모리");
    });

    it("MEMORY.md 를 바깥에서만 썼으면 싣지 않는다", async () =>
    {
        const other = await projectInLedger("바깥 메모리", config);
        const found = await higgsPlaceOf({ kind: "project", projectId: other.id }, config);
        const theirs: SpaceScope = { kind: "project", projectId: other.id };

        if (found.kind !== "higgs")
        {
            throw new Error("Higgs 프로젝트가 아니다");
        }

        const session = await higgs.open({ drive: found.drive, access: "read_write", author: { actor: "system" } });

        if (session === undefined)
        {
            throw new Error("세션이 열리지 않았다");
        }

        await higgs.commit(session, [await higgs.put(session, `/${MEMORY_INDEX}`, text("바깥에서만"))], "직접");
        await reconcileIndex(found, {}, config);

        expect((await readDriveFile(theirs, MEMORY_INDEX, maker, config))?.content).toBe("바깥에서만");
        expect(await memoryIndex(theirs, maker, config)).toBeUndefined();
    });
});

describe("드라이브 이름", () =>
{
    it("다른 조직의 프로젝트 번호로는 Higgs 세션이 열리지 않는다", async () =>
    {
        const neighbor = "00000000-0000-4000-8000-0000000004b1";
        const outsider = { userId: "00000000-0000-4000-8000-0000000004b2", name: "이웃" };

        await config.store.ensureTenant({ id: neighbor, name: "이웃 조직" }, new Date().toISOString());
        await config.store.ensureMember(neighbor, { ...outsider, role: "owner" });

        const opened: Array<string> = [];
        const watched = { ...higgs, open: async (input: Parameters<typeof higgs.open>[0]) =>
        {
            opened.push(input.drive);

            return higgs.open(input);
        } };
        const theirs: KernelConfig = { ...kernelFor(neighbor, { kind: "person", userId: outsider.userId, role: "owner", name: outsider.name }, config), higgs: { spaces: watched, prefix: PREFIX } };

        expect(await higgsPlaceOf(scope, theirs)).toEqual({ kind: "native" });
        expect(await higgsPlaceOfSpace(await spaceId(), theirs)).toEqual({ kind: "native" });
        expect(await higgsPlaceOfSpace(await spaceId(), config)).toEqual(place);
        expect(await readDriveFile(scope, "내력.md", { type: "user_actor", userId: outsider.userId }, theirs)).toBeUndefined();
        expect(await writeDriveFile(scope, { path: "남의 것.md", content: "x", baseVersion: 0 }, { type: "user_actor", userId: outsider.userId }, theirs)).toBeUndefined();
        expect(opened).toEqual([]);
        expect(place.drive).toBe(higgsDriveName({ prefix: PREFIX, tenantId: config.tenantId, projectId: scope.kind === "project" ? scope.projectId : "" }));
    });
});
