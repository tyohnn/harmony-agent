import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { decodeVaultKey, seal, unseal, vaultKey } from "./vault";

/**
 * 앱 자격 증명 금고의 봉인(7b-2). AES-256-GCM 이고, 봉인은 문맥(테넌트 · 앱 · 쓰임)에 묶인다.
 */
const KEY = Buffer.alloc(32, 7);
const OTHER = Buffer.alloc(32, 8);
const root = mkdtempSync(join(tmpdir(), "kernel-vault-"));

afterAll(() =>
{
    rmSync(root, { recursive: true, force: true });
});

describe("금고의 봉인", () =>
{
    it("봉인한 글은 같은 열쇠 · 같은 문맥으로만 풀리고, 같은 글도 봉인할 때마다 다르다", () =>
    {
        const sealed = seal(KEY, "{\"accessToken\":\"at_1\"}", "t/a/tokens");

        expect(sealed).toMatch(/^v1\.[0-9a-f]{8}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
        expect(sealed).not.toContain("at_1");
        expect(unseal(KEY, sealed, "t/a/tokens")).toBe("{\"accessToken\":\"at_1\"}");
        expect(seal(KEY, "{\"accessToken\":\"at_1\"}", "t/a/tokens")).not.toBe(sealed);
    });

    it("다른 열쇠 · 다른 문맥(다른 앱의 줄로 옮겨 적은 글) · 고친 글은 풀리지 않는다", () =>
    {
        const sealed = seal(KEY, "비밀", "t/a/tokens");
        const [version, id, iv, body] = sealed.split(".");
        const flipped = `${version}.${id}.${iv}.${(body ?? "").slice(0, -2)}${(body ?? "").endsWith("AA") ? "AB" : "AA"}`;

        expect(unseal(OTHER, sealed, "t/a/tokens")).toBeUndefined();
        expect(unseal(KEY, sealed, "t/b/tokens")).toBeUndefined();
        expect(unseal(KEY, sealed, "t/a/pending")).toBeUndefined();
        expect(unseal(KEY, flipped, "t/a/tokens")).toBeUndefined();
        expect(unseal(KEY, "v2.x.y.z", "t/a/tokens")).toBeUndefined();
    });

    it("열쇠는 base64 · base64url · 16진수로 적은 32바이트만 받는다", () =>
    {
        expect(decodeVaultKey(KEY.toString("base64"))).toEqual(KEY);
        expect(decodeVaultKey(KEY.toString("base64url"))).toEqual(KEY);
        expect(decodeVaultKey(KEY.toString("hex"))).toEqual(KEY);
        expect(decodeVaultKey("짧은 열쇠")).toBeUndefined();
        expect(vaultKey(root, { KERNEL_VAULT_KEY: "AAAA" })).toEqual({ ok: false, reason: "invalid" });
        expect(vaultKey(root, { KERNEL_VAULT_KEY: KEY.toString("base64") })).toMatchObject({ ok: true, key: KEY });
    });

    it("열쇠가 없으면 프로덕션에서는 금고를 닫고, 개발에서는 .sessions/vault.key 를 0600 으로 만들어 다시 쓴다", () =>
    {
        expect(vaultKey(root, { NODE_ENV: "production" })).toEqual({ ok: false, reason: "missing" });

        const first = vaultKey(root, {});
        const file = join(root, ".sessions", "vault.key");

        expect(first.ok).toBe(true);
        expect(existsSync(file)).toBe(true);
        expect(statSync(file).mode & 0o777).toBe(0o600);
        expect(vaultKey(root, {})).toEqual(first);
        expect(decodeVaultKey(readFileSync(file, "utf8"))).toEqual(first.ok ? first.key : undefined);
    });
});
