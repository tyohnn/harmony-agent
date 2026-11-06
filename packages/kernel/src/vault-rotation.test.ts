import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { memoryStore, type Store } from "@os-playground/ledger";
import { sealContext } from "@os-playground/apps";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { kernelEnv, type KernelEnv } from "./config";
import { keyId, keyIdOf, seal, unseal } from "./vault";
import { resealVault } from "./vault-rotation";

/**
 * 금고의 열쇠 돌리기. 앞선 열쇠로 봉인한 줄을 지금 열쇠로 다시 봉인한다(`scripts/reseal-vault.mjs` 가 부른다).
 *
 * ⚠ 열쇠는 시험 열쇠다. 결과에는 줄의 수와 열쇠 표지만 있다.
 */
const OLD = Buffer.alloc(32, 1);
const NEW = Buffer.alloc(32, 2);
const LOST = Buffer.alloc(32, 3);
const A = "00000000-0000-4000-8000-0000000000a1";
const B = "00000000-0000-4000-8000-0000000000b1";
const ROTATED = { KERNEL_VAULT_KEY: NEW.toString("base64"), KERNEL_VAULT_KEY_PREVIOUS: OLD.toString("base64") };
const NOW = new Date("2026-11-05T09:00:00.000Z");
let root = "";
let store: Store;
let env: KernelEnv;

const tokens = (tenantId: string, appId: string): string => sealContext(tenantId, appId, "tokens");

beforeAll(() =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-vault-rotation-"));
    writeFileSync(join(root, "turbo.json"), "{}");
});

beforeEach(async () =>
{
    store = memoryStore();
    env = { ...kernelEnv({ PATH: process.env.PATH }, root), store };
    await store.ensureTenant({ id: A, name: "가" });
    await store.ensureTenant({ id: B, name: "나" });
});

afterAll(() =>
{
    rmSync(root, { recursive: true, force: true });
});

describe("금고의 열쇠 돌리기", () =>
{
    it("모든 조직의 줄에서 앞선 열쇠로 봉인한 토큰과 흐름을 지금 열쇠로 다시 봉인하고, 푼 글은 그대로이며, 다시 돌리면 고칠 것이 없다", async () =>
    {
        await store.saveAppCredential(A, { appId: "alpha", holder: "org", status: "connected", sealed: seal(OLD, "가의 토큰", tokens(A, "alpha")), pending: seal(OLD, "가의 흐름", sealContext(A, "alpha", "pending")), now: "2026-11-05T01:00:00.000Z" });
        await store.saveAppCredential(B, { appId: "alpha", holder: "org", status: "connected", sealed: seal(NEW, "나의 토큰", tokens(B, "alpha")), now: "2026-11-05T01:00:00.000Z" });
        await store.saveAppCredential(B, { appId: "beta", holder: "org", status: "pending", now: "2026-11-05T01:00:00.000Z" });

        const first = await resealVault(env, ROTATED, NOW);
        const mine = await store.getAppCredential(A, "alpha", "org");

        expect(first).toEqual({ ok: true, report: { keyId: keyId(NEW), rows: 3, resealed: 1, current: 2, unreadable: 0 } });
        expect(keyIdOf(mine?.sealed ?? "")).toBe(keyId(NEW));
        expect(keyIdOf(mine?.pending ?? "")).toBe(keyId(NEW));
        expect(unseal([NEW], mine?.sealed ?? "", tokens(A, "alpha"))).toBe("가의 토큰");
        expect(unseal([NEW], mine?.pending ?? "", sealContext(A, "alpha", "pending"))).toBe("가의 흐름");
        expect(mine).toMatchObject({ status: "connected", updatedAt: NOW.toISOString(), createdAt: "2026-11-05T01:00:00.000Z" });
        expect(await resealVault(env, ROTATED, NOW)).toEqual({ ok: true, report: { keyId: keyId(NEW), rows: 3, resealed: 0, current: 3, unreadable: 0 } });
    });

    it("꾸러미에 없는 열쇠로 봉인한 글은 건드리지 않고 풀지 못한 줄로 센다", async () =>
    {
        const lost = seal(LOST, "잃은 열쇠의 토큰", tokens(A, "alpha"));

        await store.saveAppCredential(A, { appId: "alpha", holder: "org", status: "connected", sealed: lost, now: "2026-11-05T01:00:00.000Z" });

        expect(await resealVault(env, ROTATED, NOW)).toMatchObject({ ok: true, report: { rows: 1, resealed: 0, unreadable: 1 } });
        expect((await store.getAppCredential(A, "alpha", "org"))?.sealed).toBe(lost);
    });

    it("지금 열쇠(KERNEL_VAULT_KEY)가 없으면 개발용 열쇠 파일로 떨어지지 않고 아무것도 고치지 않는다", async () =>
    {
        const sealed = seal(OLD, "가의 토큰", tokens(A, "alpha"));

        await store.saveAppCredential(A, { appId: "alpha", holder: "org", status: "connected", sealed, now: "2026-11-05T01:00:00.000Z" });

        expect(await resealVault(env, { KERNEL_VAULT_KEY_PREVIOUS: OLD.toString("base64") }, NOW)).toEqual({ ok: false, reason: "missing" });
        expect(await resealVault(env, { KERNEL_VAULT_KEY: "짧은 열쇠" }, NOW)).toEqual({ ok: false, reason: "invalid" });
        expect((await store.getAppCredential(A, "alpha", "org"))?.sealed).toBe(sealed);
    });

    it("줄마다 장부의 잠금 안에서 다시 읽어 고친다(그사이의 토큰 갱신을 지난 글로 덮지 않는다)", async () =>
    {
        const locked: Array<string> = [];
        const watched: Store = {
            ...store,
            lockAppCredential: async (tenantId, appId, holder, work) =>
            {
                locked.push(`${tenantId}/${appId}`);

                return store.lockAppCredential(tenantId, appId, holder, work);
            },
        };

        await store.saveAppCredential(A, { appId: "alpha", holder: "org", status: "connected", sealed: seal(OLD, "가의 토큰", tokens(A, "alpha")), now: "2026-11-05T01:00:00.000Z" });
        await resealVault({ ...env, store: watched }, ROTATED, NOW);

        expect(locked).toEqual([`${A}/alpha`]);
    });
});
