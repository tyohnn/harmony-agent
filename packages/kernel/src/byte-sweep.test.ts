import { describe, expect, it } from "vitest";

import { memoryBytes, memoryStore, type ByteStore } from "@os-playground/agents";

import { sweepAllBytes, sweepBytes } from "./byte-sweep";
import { ensureTenant, localConfig, type KernelConfig } from "./config";

/**
 * 지울 바이트의 대기열(2026-11-23). 팀을 지운 마이그레이션이 팀 공간의 바이트 키를 남기고, 서버가 뜰 때 커널이 바이트 저장소에서 지운다.
 * DB 와 바이트 저장소는 메모리 구현이다.
 */
const OTHER = "00000000-0000-4000-8000-0000000000f2";
const SPACE = "00000000-0000-4000-8000-0000000000f1";
const at = "2026-11-23T00:00:00.000Z";
const key = (tenant: string, file: string): string => `drive/${tenant}/${SPACE}/${file}/v1`;

const fresh = async (bytes: ByteStore = memoryBytes()): Promise<KernelConfig> =>
{
    const config = { ...localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" }), store: memoryStore(), bytes };

    await ensureTenant(config);
    await config.store.ensureTenant({ id: OTHER, name: "이웃" }, at);

    return config;
};

const put = async (bytes: ByteStore, keys: ReadonlyArray<string>): Promise<void> =>
{
    for (const each of keys)
    {
        await bytes.put(each, new Uint8Array([1, 2, 3]), "text/markdown");
    }
};

describe("지울 바이트의 대기열", () =>
{
    it("서버가 뜰 때 조직마다 대기열의 바이트를 바이트 저장소에서 지우고 대기열에서 뺀다. 대기열에 없는 바이트는 그대로 둔다 — 마이그레이션이 지운 팀 공간의 바이트가 남지 않게", async () =>
    {
        const bytes = memoryBytes();
        const config = await fresh(bytes);
        const [mine, theirs, kept] = [key(config.tenantId, "a"), key(OTHER, "b"), key(config.tenantId, "c")];

        await put(bytes, [mine, theirs, kept]);
        await config.store.queueByteSweep(config.tenantId, [mine], at);
        await config.store.queueByteSweep(OTHER, [theirs], at);

        await sweepAllBytes(config);

        expect([...bytes.keys()]).toEqual([kept]);
        expect(await config.store.listByteSweep(config.tenantId, 10)).toEqual([]);
        expect(await config.store.listByteSweep(OTHER, 10)).toEqual([]);
    });

    it("한 조직의 정리는 그 조직의 대기열만 지운다 — 다른 조직의 키가 같은 꼴이어도 건드리지 않게", async () =>
    {
        const bytes = memoryBytes();
        const config = await fresh(bytes);
        const [mine, theirs] = [key(config.tenantId, "a"), key(OTHER, "b")];

        await put(bytes, [mine, theirs]);
        await config.store.queueByteSweep(config.tenantId, [mine], at);
        await config.store.queueByteSweep(OTHER, [theirs], at);

        expect(await sweepBytes(config)).toMatchObject({ swept: 1, skipped: 0, failed: 0 });
        expect([...bytes.keys()]).toEqual([theirs]);
        expect((await config.store.listByteSweep(OTHER, 10)).map((row) => row.key)).toEqual([theirs]);
    });

    it("남의 조직의 키 · 꼴이 틀린 키 · 아직 가리키는 파일이 있는 키는 바이트 저장소에서 지우지 않고 대기열에서만 뺀다 — 되돌릴 수 없는 삭제가 판정을 지나게", async () =>
    {
        const bytes = memoryBytes();
        const config = await fresh(bytes);
        const space = await config.store.ensureSpace(config.tenantId, { id: SPACE, scope: { kind: "org" }, createdAt: at });
        const [foreign, live] = [key(OTHER, "a"), key(config.tenantId, "b")];
        const crooked = `drive/${config.tenantId}/../${SPACE}/c/v1`;

        await put(bytes, [foreign, live]);
        await config.store.writeDriveFile(config.tenantId, space?.id ?? "", { id: crypto.randomUUID(), fileId: crypto.randomUUID(), path: "지침.md", blob: { key: live, size: 3, sha256: "a".repeat(64), mediaType: "text/markdown" }, author: { type: "user_actor", userId: "u" }, now: at });
        await config.store.queueByteSweep(config.tenantId, [foreign, crooked, live], at);

        expect(await sweepBytes(config)).toMatchObject({ swept: 0, skipped: 3, failed: 0 });
        expect([...bytes.keys()].sort()).toEqual([foreign, live].sort());
        expect(await config.store.listByteSweep(config.tenantId, 10)).toEqual([]);
    });

    it("바이트 저장소가 지우지 못한 키는 대기열에 남아 다음에 뜰 때 다시 지운다 — 닫힌 저장소에서 키를 잃지 않게", async () =>
    {
        const config = await fresh();
        const closed: ByteStore = { kind: "closed", put: () => Promise.reject(new Error("닫힘")), get: () => Promise.reject(new Error("닫힘")), remove: () => Promise.reject(new Error("닫힘")), signedUrl: () => Promise.reject(new Error("닫힘")) };
        const waiting = key(config.tenantId, "a");

        await config.store.queueByteSweep(config.tenantId, [waiting], at);
        await sweepAllBytes({ ...config, bytes: closed });

        expect((await config.store.listByteSweep(config.tenantId, 10)).map((row) => row.key)).toEqual([waiting]);

        // ⚠ 저장소가 다시 열리면 지운다. 이미 없는 키도 조용히 넘긴다
        expect(await sweepBytes(config)).toMatchObject({ swept: 1, failed: 0 });
        expect(await config.store.listByteSweep(config.tenantId, 10)).toEqual([]);
    });

    it("바이트 저장소가 지우지 못한 이유는 키를 가린 글로 종류마다 센다 — 로그에 키 · 경로가 섞이지 않게", async () =>
    {
        const bytes = memoryBytes();
        const failing: ByteStore = { ...bytes, remove: (each) => Promise.reject(new Error(`지우지 못했어요: ${each}`)) };
        const config = await fresh(failing);
        const [first, second] = [key(config.tenantId, "a"), key(config.tenantId, "b")];

        await config.store.queueByteSweep(config.tenantId, [first, second], at);

        const round = await sweepBytes(config);

        expect(round).toEqual({ swept: 0, skipped: 0, failed: 2, failures: { "지우지 못했어요: <키>": 2 } });
        expect(JSON.stringify(round)).not.toContain(config.tenantId);
    });
});
