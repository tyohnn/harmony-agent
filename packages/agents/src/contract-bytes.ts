import { expect, it } from "vitest";

import { driveObjectKey, type ByteStore } from "./drive-bytes";

/**
 * 바이트 저장소의 계약 한 벌(`@os-playground/agents/contract-bytes`). 메모리 구현 · 로컬(파일 시스템) 어댑터 · Supabase Storage 어댑터(흉내 낸
 * `fetch`)가 함께 지난다. **테스트 이름이 바이트 저장소의 규칙이다.**
 */
const digest = (seed: string): string => seed.repeat(64).slice(0, 64);

const keyOf = (version: string, path: string = "a"): string =>
    driveObjectKey({ tenantId: "00000000-0000-4000-8000-000000000001", spaceId: "00000000-0000-4000-8000-0000000000aa", pathDigest: digest(path), versionId: version });

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff]);

export const byteStoreContract = (ready: () => Promise<ByteStore>): void =>
{
    it("둔 바이트를 같은 열쇠로 그대로 돌려준다. 글이 아닌 바이트(그림)도 한 바이트도 바뀌지 않는다", async () =>
    {
        const store = await ready();
        const text = new TextEncoder().encode("# 가을 브리프");

        await store.put(keyOf("00000000-0000-4000-8000-000000000b01"), text, "text/markdown");
        await store.put(keyOf("00000000-0000-4000-8000-000000000b02", "b"), PNG, "image/png");

        expect(new TextDecoder().decode(await store.get(keyOf("00000000-0000-4000-8000-000000000b01")))).toBe("# 가을 브리프");
        expect([...(await store.get(keyOf("00000000-0000-4000-8000-000000000b02", "b"))) ?? []]).toEqual([...PNG]);
    });

    it("이미 있는 열쇠에는 쓰지 않고 던지며, 있던 바이트를 그대로 둔다. 판마다 열쇠가 달라 지난 판이 덮이지 않는다", async () =>
    {
        const store = await ready();
        const key = keyOf("00000000-0000-4000-8000-000000000b03");

        await store.put(key, new TextEncoder().encode("첫 판"), "text/plain");

        await expect(store.put(key, new TextEncoder().encode("덮어쓰기"), "text/plain")).rejects.toThrow();
        expect(new TextDecoder().decode(await store.get(key))).toBe("첫 판");
    });

    it("없는 열쇠는 없는 것으로 답하고, 지운 열쇠도 없는 것으로 답하며, 없는 열쇠를 지워도 조용히 넘긴다", async () =>
    {
        const store = await ready();
        const key = keyOf("00000000-0000-4000-8000-000000000b04");

        expect(await store.get(keyOf("00000000-0000-4000-8000-000000000b05"))).toBeUndefined();

        await store.put(key, PNG, "image/png");
        await store.remove(key);
        await store.remove(keyOf("00000000-0000-4000-8000-000000000b06"));

        expect(await store.get(key)).toBeUndefined();
    });

    it("드라이브 열쇠의 모양이 아닌 열쇠(경로를 벗어나거나 다른 접두사)는 받지 않는다", async () =>
    {
        const store = await ready();

        for (const key of ["../escape", "drive/../../etc/passwd", "other/a/b/c/d", `${keyOf("00000000-0000-4000-8000-000000000b07")}/more`])
        {
            await expect(store.put(key, PNG, "image/png")).rejects.toThrow();
        }
    });
};
