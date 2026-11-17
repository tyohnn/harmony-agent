import { describe, expect, it } from "vitest";

import { DRIVE_FILE_LIMIT, emptyLedger, memoryBytes, memoryStore, type ByteStore, type FileAuthor, type FileVersion, type LedgerState, type SpaceScope } from "@os-playground/agents";

import { ensureTenant, LOCAL_TENANT, LOCAL_USER, localConfig, type KernelConfig } from "./config";
import { driveDownload, driveFileHistory, readDriveBytes, readDriveFile, writeDriveFile, type DriveCaller } from "./drive";
import { moveDriveBytes, sha256Hex } from "./drive-bytes";
import { driveRead } from "./system-tools/drive";
import { hireInLedger, sessionInLedger } from "./testing/fixtures";

/**
 * 드라이브의 바이트(바이트 저장소). DB 는 버전마다 바이트의 위치만 들고, 바이트는 바이트 저장소에 있다. 판정은 `drive.test.ts` 가 재고,
 * 이 테스트는 바이트가 어디에 서고 어떻게 읽히며 옮기기 전의 버전이 어떻게 옮겨지는지를 확인한다. 바이트 저장소는 메모리 구현이다.
 */
const owner: DriveCaller = { type: "user_actor", userId: LOCAL_USER.id };
const org: SpaceScope = { kind: "org" };
const SPACE = "00000000-0000-4000-8000-0000000000d1";
const person: FileAuthor = { type: "user_actor", userId: LOCAL_USER.id };
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

const fresh = async (bytes: ByteStore & { readonly keys?: () => ReadonlyArray<string> } = memoryBytes(), state: LedgerState = emptyLedger()): Promise<KernelConfig> =>
{
    const config = { ...localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" }), store: memoryStore(state), bytes };

    await ensureTenant(config);

    return config;
};

const inline = (id: string, version: number, text: string | null, minute: number): FileVersion => ({
    id,
    spaceId: SPACE,
    fileId: "00000000-0000-4000-8000-0000000000d2",
    path: "지침.md",
    version,
    operation: text === null ? "deleted" : version === 1 ? "created" : "modified",
    body: text === null ? null : { kind: "inline", text },
    author: person,
    createdAt: `2026-11-05T00:0${minute}:00.000Z`,
});

/** 바이트 저장소 전에 쓴 조직 공간: 지침.md 의 1버전(텍스트) · 2버전(텍스트, 지금 버전) */
const legacy = (): LedgerState =>
{
    const state = emptyLedger();

    state.spaces[SPACE] = { id: SPACE, tenantId: LOCAL_TENANT.id, scope: org, createdAt: "2026-11-05T00:00:00.000Z" };
    state.driveLog[SPACE] = [inline("00000000-0000-4000-8000-0000000000e1", 1, "첫 지침", 1), inline("00000000-0000-4000-8000-0000000000e2", 2, "둘째 지침", 2)];
    state.driveFiles[SPACE] = { "지침.md": { spaceId: SPACE, fileId: "00000000-0000-4000-8000-0000000000d2", path: "지침.md", version: 2, size: 13, mediaType: "text/markdown", body: { kind: "inline", text: "둘째 지침" }, author: person, updatedAt: "2026-11-05T00:02:00.000Z" } };

    return state;
};

/** 무엇을 하든 실패하는 바이트 저장소. 프로덕션에서 선택하지 못했을 때와 같다 */
const closed: ByteStore = { kind: "closed", put: () => Promise.reject(new Error("닫힘")), get: () => Promise.reject(new Error("닫힘")), remove: () => Promise.reject(new Error("닫힘")), signedUrl: () => Promise.reject(new Error("닫힘")) };

describe("드라이브의 바이트", () =>
{
    it("그림을 바이트로 쓰면 버전마다 객체 하나가 서고 DB 는 그 위치(크기 · 해시 · 형식)만 들며, 지난 버전의 바이트도 그대로 읽힌다", async () =>
    {
        const bytes = memoryBytes();
        const config = await fresh(bytes);
        const second = new Uint8Array([...PNG, 4]);

        await writeDriveFile(org, { path: "그림/표지.png", content: PNG }, owner, config);
        await writeDriveFile(org, { path: "그림/표지.png", content: second }, owner, config);

        const space = await config.store.getSpace(config.tenantId, org);
        const versions = await config.store.driveFileVersions(config.tenantId, space?.id ?? "", "그림/표지.png");

        expect(bytes.keys()).toHaveLength(2);
        expect(versions.map((version) => version.body)).toEqual([
            { kind: "stored", blob: { key: expect.stringMatching(/^drive\//), size: PNG.length, sha256: sha256Hex(PNG), mediaType: "image/png" } },
            { kind: "stored", blob: { key: expect.stringMatching(/^drive\//), size: second.length, sha256: sha256Hex(second), mediaType: "image/png" } },
        ]);
        expect([...(await readDriveBytes(org, "그림/표지.png", owner, config, 1))?.bytes ?? []]).toEqual([...PNG]);
        expect([...(await readDriveBytes(org, "그림/표지.png", owner, config))?.bytes ?? []]).toEqual([...second]);
        expect((await driveFileHistory(org, "그림/표지.png", owner, config))?.map((version) => [version.version, version.size, version.mediaType])).toEqual([[1, PNG.length, "image/png"], [2, second.length, "image/png"]]);
    });

    it("텍스트 파일은 텍스트로 읽히고, 그림과 1MB 를 넘는 텍스트는 내용 없이(null) 크기와 형식으로 읽힌다", async () =>
    {
        const config = await fresh();
        const long = "가".repeat(400_000);

        await writeDriveFile(org, { path: "브리프.md", content: "# 가을" }, owner, config);
        await writeDriveFile(org, { path: "표지.png", content: PNG }, owner, config);
        await writeDriveFile(org, { path: "긴 글.txt", content: long }, owner, config);

        expect(await readDriveFile(org, "브리프.md", owner, config)).toMatchObject({ content: "# 가을", mediaType: "text/markdown", size: 8 });
        expect(await readDriveFile(org, "표지.png", owner, config)).toMatchObject({ content: null, mediaType: "image/png", size: PNG.length });
        expect(await readDriveFile(org, "긴 글.txt", owner, config)).toMatchObject({ content: null, mediaType: "text/plain", size: 1_200_000 });
    });

    it("4MB 를 넘는 파일과 모양이 아닌 형식은 invalid 이고 바이트 저장소에 아무것도 두지 않는다. 텍스트를 그림의 경로에 써도 그림으로 적히지 않는다", async () =>
    {
        const bytes = memoryBytes();
        const config = await fresh(bytes);

        expect(await writeDriveFile(org, { path: "큰.bin", content: new Uint8Array(DRIVE_FILE_LIMIT + 1) }, owner, config)).toEqual({ kind: "invalid" });
        expect(await writeDriveFile(org, { path: "a.bin", content: PNG, mediaType: "image/png; x=1" }, owner, config)).toEqual({ kind: "invalid" });
        expect(bytes.keys()).toEqual([]);

        await writeDriveFile(org, { path: "가짜.png", content: "그림이 아니에요" }, owner, config);

        expect(await readDriveFile(org, "가짜.png", owner, config)).toMatchObject({ mediaType: "text/plain", content: "그림이 아니에요" });
    });

    it("같은 바이트를 다시 쓰면 버전을 쌓지 않고 올리지도 않으며, 기준 버전이 어긋나 DB 가 받지 않은 쓰기는 둔 바이트를 삭제한다", async () =>
    {
        const bytes = memoryBytes();
        const config = await fresh(bytes);

        await writeDriveFile(org, { path: "표지.png", content: PNG, baseVersion: 0 }, owner, config);

        expect(await writeDriveFile(org, { path: "표지.png", content: PNG }, owner, config)).toEqual({ kind: "unchanged" });
        expect(await writeDriveFile(org, { path: "표지.png", content: new Uint8Array([9]), baseVersion: 0 }, owner, config)).toEqual({ kind: "conflict" });
        expect(bytes.keys()).toHaveLength(1);
    });

    it("읽지 못하는 공간의 바이트와 받는 경로는 없는 것으로 답한다. 서명한 주소를 주는 저장소면 받는 경로는 주소이고, 그림이 아니면 다운로드할 이름을 붙인다", async () =>
    {
        const signed: Array<string | undefined> = [];
        const base = memoryBytes();
        const bytes: ByteStore = { ...base, kind: "supabase", signedUrl: async (key, seconds, download) =>
        {
            signed.push(download);

            return `https://storage.example/${key}?ttl=${seconds}`;
        } };
        const config = await fresh(bytes);
        const bare: DriveCaller = { type: "session_actor", sessionId: await sessionInLedger(config) };

        await writeDriveFile(org, { path: "보고서.pdf", content: PNG, mediaType: "application/pdf" }, owner, config);
        await writeDriveFile(org, { path: "표지.png", content: PNG }, owner, config);

        expect(await readDriveBytes(org, "보고서.pdf", bare, config)).toBeUndefined();
        expect(await driveDownload(org, "보고서.pdf", bare, config)).toBeUndefined();
        expect(await driveDownload(org, "보고서.pdf", owner, config)).toMatchObject({ kind: "redirect", url: expect.stringMatching(/ttl=60$/) });
        expect(await driveDownload(org, "표지.png", owner, config)).toMatchObject({ kind: "redirect" });
        expect(signed).toEqual(["보고서.pdf", undefined]);
    });

    it("로컬처럼 서명한 주소가 없는 저장소면 받는 경로는 바이트 그대로이고, 같은 출처에서 보여 줘도 되는 그림만 inline 이다", async () =>
    {
        const config = await fresh();

        await writeDriveFile(org, { path: "표지.png", content: PNG }, owner, config);
        await writeDriveFile(org, { path: "그림.svg", content: "<svg/>" }, owner, config);

        expect(await driveDownload(org, "표지.png", owner, config)).toMatchObject({ kind: "bytes", inline: true, entry: { mediaType: "image/png" } });
        expect(await driveDownload(org, "그림.svg", owner, config)).toMatchObject({ kind: "bytes", inline: false, entry: { mediaType: "image/svg+xml" } });
    });
});

describe("옮기기 전의 버전", () =>
{
    it("처음 읽을 때 바이트 저장소로 옮겨지고 그동안에도 그 텍스트로 읽히며, 옮긴 뒤에도 같은 텍스트가 읽힌다", async () =>
    {
        const bytes = memoryBytes();
        const config = await fresh(bytes, legacy());

        expect(await readDriveFile(org, "지침.md", owner, config)).toMatchObject({ version: 2, content: "둘째 지침" });
        expect((await config.store.readDriveFile(config.tenantId, SPACE, "지침.md"))?.body.kind).toBe("stored");
        expect(bytes.keys()).toHaveLength(1);
        expect(await readDriveFile(org, "지침.md", owner, config)).toMatchObject({ version: 2, content: "둘째 지침" });
        expect(await readDriveFile(org, "지침.md", owner, config, 1)).toMatchObject({ version: 1, content: "첫 지침" });
        expect(bytes.keys()).toHaveLength(2);
    });

    it("바이트 저장소가 닫혀 있어도 읽기는 깨지지 않고 그 텍스트로 읽히며, 옮기지 않은 채로 남는다", async () =>
    {
        const config = await fresh(closed, legacy());

        expect(await readDriveFile(org, "지침.md", owner, config)).toMatchObject({ content: "둘째 지침" });
        expect((await config.store.readDriveFile(config.tenantId, SPACE, "지침.md"))?.body.kind).toBe("inline");
    });

    it("고칠 때 지금 버전이 옮기기 전의 버전이면 먼저 옮겨, 같은 텍스트의 쓰기는 버전을 쌓지 않고 다른 텍스트는 다음 버전이 된다", async () =>
    {
        const config = await fresh(memoryBytes(), legacy());

        expect(await writeDriveFile(org, { path: "지침.md", content: "둘째 지침" }, owner, config)).toEqual({ kind: "unchanged" });
        expect(await writeDriveFile(org, { path: "지침.md", content: "셋째 지침", baseVersion: 2 }, owner, config)).toMatchObject({ kind: "written", version: { version: 3, fileId: "00000000-0000-4000-8000-0000000000d2" } });
    });

    it("옮기는 길(moveDriveBytes)은 조직의 옮기기 전의 버전을 모두 옮기고, 다시 호출해도 할 일이 없으며, 옮긴 버전은 그 텍스트의 바이트다", async () =>
    {
        const bytes = memoryBytes();
        const config = await fresh(bytes, legacy());

        expect(await moveDriveBytes(config)).toEqual({ moved: 2, failed: 0 });
        expect(await moveDriveBytes(config)).toEqual({ moved: 0, failed: 0 });
        expect(await config.store.listInlineDriveVersions(config.tenantId, 10)).toEqual([]);
        expect(new TextDecoder().decode((await readDriveBytes(org, "지침.md", owner, config, 1))?.bytes)).toBe("첫 지침");
    });

    it("바이트 저장소가 닫혀 있으면 옮기는 경로는 실패한 수를 돌려주고 DB 를 바꾸지 않는다", async () =>
    {
        const config = await fresh(closed, legacy());

        expect(await moveDriveBytes(config)).toEqual({ moved: 0, failed: 2 });
        expect(await config.store.listInlineDriveVersions(config.tenantId, 10)).toHaveLength(2);
    });
});

describe("에이전트의 drive.read", () =>
{
    it("텍스트가 아닌 파일은 내용 없이 형식 · 크기와 사람이 받을 경로를 알리고, 텍스트 파일은 지금처럼 텍스트를 준다", async () =>
    {
        const config = await fresh();
        const instanceId = await hireInLedger(config, "조사");
        const caller = { sessionId: await sessionInLedger(config, instanceId), instanceId };

        await writeDriveFile(org, { path: "표지.png", content: PNG }, owner, config);
        await writeDriveFile(org, { path: "공지.md", content: "모두 보세요" }, owner, config);

        expect(await driveRead.call({ space: "org", path: "표지.png" }, caller, config)).toMatchObject({
            ok: true,
            data: { path: "표지.png", version: 1, mediaType: "image/png", size: PNG.length, content: null, note: expect.stringMatching(/드라이브 화면/) },
        });
        expect(await driveRead.call({ space: "org", path: "공지.md" }, caller, config)).toMatchObject({ ok: true, data: { content: "모두 보세요" } });
    });
});
