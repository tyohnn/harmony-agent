import { expect, it } from "vitest";

import type { Store } from "./store";

/**
 * 장부 계약 가운데 자격 증명 금고(2026-11-08). `storeContract` 가 같은 묶음 안에서 부른다.
 *
 * ⚠ 장부는 봉인한 글을 풀지 않고 받은 그대로 적고 돌려준다. 누가 만들고 지우는지, 값을 어떻게 봉인하는지는 커널이 정한다.
 */
const id = (): string => crypto.randomUUID();

const T1 = "2026-11-08T01:00:00.000Z";
const T2 = "2026-11-08T02:00:00.000Z";

const bearer = (name: string, now = T1) => ({ id: id(), name, type: "bearer" as const, serverUrl: "https://mcp.example.com", sealed: "v1.abcd1234.iv.body", now });

export const vaultContract = (ready: () => Promise<Store>, A: string, B: string): void =>
{
    it("금고를 만들면 받은 칸 그대로 돌려주고, 그 조직에서만 읽히며, 목록은 만든 차례다", async () =>
    {
        const store = await ready();
        const first = await store.createVault(A, { id: id(), name: "운영", createdBy: "user-1", now: T1 });
        const second = await store.createVault(A, { id: id(), name: "시험", now: T2 });

        expect(first).toEqual({ id: first.id, tenantId: A, name: "운영", createdBy: "user-1", createdAt: T1, updatedAt: T1 });
        expect(second.createdBy).toBeUndefined();
        expect(await store.getVault(A, first.id)).toEqual(first);
        expect((await store.listVaults(A)).map((row) => row.id)).toEqual([first.id, second.id]);
    });

    it("두 조직: VaultStore.createVault · VaultStore.getVault · VaultStore.listVaults · VaultStore.renameVault · VaultStore.archiveVault · VaultStore.deleteVault 는 다른 조직의 금고를 보지도 고치지도 못한다", async () =>
    {
        const store = await ready();
        const mine = await store.createVault(A, { id: id(), name: "내 금고", now: T1 });
        const theirs = await store.createVault(B, { id: id(), name: "남의 금고", now: T1 });

        expect(await store.getVault(A, theirs.id)).toBeUndefined();
        expect((await store.listVaults(A)).map((row) => row.id)).toEqual([mine.id]);
        expect(await store.renameVault(A, theirs.id, "가로채기", T2)).toBeUndefined();
        expect(await store.archiveVault(A, theirs.id, T2)).toBeUndefined();
        expect(await store.deleteVault(A, theirs.id)).toBe(false);
        expect((await store.getVault(B, theirs.id))?.name).toBe("남의 금고");
    });

    it("이름을 바꾸면 고친 때가 바뀌고, 보관한 금고는 읽기만 한다. 다시 보관해도 처음 보관한 때를 둔다", async () =>
    {
        const store = await ready();
        const vault = await store.createVault(A, { id: id(), name: "옛 이름", now: T1 });
        const renamed = await store.renameVault(A, vault.id, "새 이름", T2);

        expect(renamed).toMatchObject({ name: "새 이름", createdAt: T1, updatedAt: T2 });

        const archived = await store.archiveVault(A, vault.id, T2);

        expect(archived?.archivedAt).toBe(T2);
        expect((await store.archiveVault(A, vault.id, "2026-11-09T00:00:00.000Z"))?.archivedAt).toBe(T2);
        expect(await store.renameVault(A, vault.id, "또 바꿈", T2)).toBe("archived");
        expect(await store.createVaultCredential(A, vault.id, bearer("토큰"))).toBe("archived");
    });

    it("자격 증명을 더하면 봉인한 글을 그대로 적고, 목록은 만든 차례이며 다른 금고의 줄은 섞이지 않는다", async () =>
    {
        const store = await ready();
        const vault = await store.createVault(A, { id: id(), name: "금고", now: T1 });
        const other = await store.createVault(A, { id: id(), name: "다른 금고", now: T1 });
        const first = await store.createVaultCredential(A, vault.id, { ...bearer("먼저"), now: T1 });
        const second = await store.createVaultCredential(A, vault.id, {
            id: id(), name: "둘째", type: "env_var", envName: "MY_KEY", sealed: "v1.abcd1234.iv2.body2",
            networking: { type: "limited", allowedHosts: ["api.example.com"] }, injection: { headers: true, body: false }, acknowledged: true, now: T2,
        });
        const oauth = await store.createVaultCredential(A, other.id, { id: id(), name: "연결", type: "mcp_oauth", serverUrl: "https://mcp.example.com", connection: "not_connected", now: T1 });

        expect(first).toMatchObject({ vaultId: vault.id, tenantId: A, type: "bearer", sealed: "v1.abcd1234.iv.body", serverUrl: "https://mcp.example.com" });
        expect(second).toMatchObject({ envName: "MY_KEY", networking: { type: "limited", allowedHosts: ["api.example.com"] }, injection: { headers: true, body: false }, acknowledged: true });
        expect(oauth).toMatchObject({ connection: "not_connected" });
        expect((await store.listVaultCredentials(A, vault.id)).map((row) => row.name)).toEqual(["먼저", "둘째"]);
        expect(await store.createVaultCredential(A, id(), bearer("없는 금고"))).toBeUndefined();

        if (typeof first === "string" || first === undefined)
        {
            expect.fail("자격 증명을 만들지 못했어요");
        }

        expect(await store.getVaultCredential(A, other.id, first.id)).toBeUndefined();
    });

    it("두 조직: VaultStore.createVaultCredential · VaultStore.getVaultCredential · VaultStore.listVaultCredentials · VaultStore.updateVaultCredential · VaultStore.archiveVaultCredential · VaultStore.deleteVaultCredential 은 다른 조직의 금고와 자격 증명을 보지도 고치지도 못한다", async () =>
    {
        const store = await ready();
        const theirs = await store.createVault(B, { id: id(), name: "남의 금고", now: T1 });
        const credential = await store.createVaultCredential(B, theirs.id, bearer("남의 토큰"));

        if (typeof credential === "string" || credential === undefined)
        {
            expect.fail("자격 증명을 만들지 못했어요");
        }

        expect(await store.createVaultCredential(A, theirs.id, bearer("끼워 넣기"))).toBeUndefined();
        expect(await store.getVaultCredential(A, theirs.id, credential.id)).toBeUndefined();
        expect(await store.listVaultCredentials(A, theirs.id)).toEqual([]);
        expect(await store.updateVaultCredential(A, theirs.id, credential.id, { name: "가로채기" }, T2)).toBeUndefined();
        expect(await store.archiveVaultCredential(A, theirs.id, credential.id, T2)).toBeUndefined();
        expect(await store.deleteVaultCredential(A, theirs.id, credential.id)).toBe(false);
        expect((await store.getVaultCredential(B, theirs.id, credential.id))?.name).toBe("남의 토큰");
    });

    it("자격 증명을 고치면 받은 칸만 바뀌고, 보관한 줄은 고치지 못하며, 지우면 사라진다", async () =>
    {
        const store = await ready();
        const vault = await store.createVault(A, { id: id(), name: "금고", now: T1 });
        const made = await store.createVaultCredential(A, vault.id, { id: id(), name: "연결", type: "mcp_oauth", serverUrl: "https://mcp.example.com", connection: "not_connected", now: T1 });

        if (typeof made === "string" || made === undefined)
        {
            expect.fail("자격 증명을 만들지 못했어요");
        }

        const connected = await store.updateVaultCredential(A, vault.id, made.id, { connection: "connected", sealed: "v1.abcd1234.iv.body", lastUsedAt: T2 }, T2);

        expect(connected).toMatchObject({ connection: "connected", sealed: "v1.abcd1234.iv.body", lastUsedAt: T2, updatedAt: T2, name: "연결" });

        expect((await store.archiveVaultCredential(A, vault.id, made.id, T2))?.archivedAt).toBe(T2);
        expect(await store.updateVaultCredential(A, vault.id, made.id, { name: "또" }, T2)).toBe("archived");
        expect(await store.deleteVaultCredential(A, vault.id, made.id)).toBe(true);
        expect(await store.getVaultCredential(A, vault.id, made.id)).toBeUndefined();
    });

    it("금고를 지우면 그 안의 자격 증명도 함께 지우고, 다른 금고의 줄은 그대로다", async () =>
    {
        const store = await ready();
        const gone = await store.createVault(A, { id: id(), name: "지울 금고", now: T1 });
        const kept = await store.createVault(A, { id: id(), name: "남길 금고", now: T1 });

        await store.createVaultCredential(A, gone.id, bearer("지워질 줄"));
        await store.createVaultCredential(A, kept.id, bearer("남을 줄"));

        expect(await store.deleteVault(A, gone.id)).toBe(true);
        expect(await store.getVault(A, gone.id)).toBeUndefined();
        expect(await store.listVaultCredentials(A, gone.id)).toEqual([]);
        expect(await store.listVaultCredentials(A, kept.id)).toHaveLength(1);
    });
};
