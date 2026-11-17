import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { decodeVaultKey, keyIdOf, seal, unseal, vaultKey } from "./vault";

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
    it("봉인한 문자열은 같은 키 · 같은 문맥으로만 풀리고, 같은 문자열도 봉인할 때마다 다르다", () =>
    {
        const sealed = seal(KEY, "{\"accessToken\":\"at_1\"}", "t/a/tokens");

        expect(sealed).toMatch(/^v1\.[0-9a-f]{8}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
        expect(sealed).not.toContain("at_1");
        expect(unseal([KEY], sealed, "t/a/tokens")).toBe("{\"accessToken\":\"at_1\"}");
        expect(seal(KEY, "{\"accessToken\":\"at_1\"}", "t/a/tokens")).not.toBe(sealed);
    });

    it("다른 키 · 다른 문맥(다른 앱의 줄로 옮겨 적은 문자열) · 고친 문자열은 풀리지 않는다", () =>
    {
        const sealed = seal(KEY, "비밀", "t/a/tokens");
        const [version, id, iv, body] = sealed.split(".");
        // ⚠ 글자를 바꾸면 base64url 의 끝 글자에 쓰이지 않는 비트만 바뀌어 같은 바이트로 풀릴 때가 있다. 풀어 낸 바이트 하나를 뒤집는다
        const bytes = Buffer.from(body ?? "", "base64url");
        bytes[0] = (bytes[0] ?? 0) ^ 0x01;
        const flipped = `${version}.${id}.${iv}.${bytes.toString("base64url")}`;

        expect(unseal([OTHER], sealed, "t/a/tokens")).toBeUndefined();
        expect(unseal([KEY], sealed, "t/b/tokens")).toBeUndefined();
        expect(unseal([KEY], sealed, "t/a/pending")).toBeUndefined();
        expect(unseal([KEY], flipped, "t/a/tokens")).toBeUndefined();
        expect(unseal([KEY], "v2.x.y.z", "t/a/tokens")).toBeUndefined();
    });

    it("봉인한 문자열의 키 표지로 키를 선택해 풀어, 앞선 키로 봉인한 문자열도 키 꾸러미에 그 키가 있으면 풀린다", () =>
    {
        const old = seal(OTHER, "지난 토큰", "t/a/tokens");
        const fresh = seal(KEY, "새 토큰", "t/a/tokens");

        expect(keyIdOf(old)).toMatch(/^[0-9a-f]{8}$/);
        expect(keyIdOf(old)).not.toBe(keyIdOf(fresh));
        expect(keyIdOf("v2.x.y.z")).toBeUndefined();
        expect(unseal([KEY, OTHER], old, "t/a/tokens")).toBe("지난 토큰");
        expect(unseal([KEY, OTHER], fresh, "t/a/tokens")).toBe("새 토큰");
        expect(unseal([KEY], old, "t/a/tokens")).toBeUndefined();
    });

    it("앞선 키(KERNEL_VAULT_KEY_PREVIOUS)는 쉼표로 여럿 받고 지금 키와 같은 것은 빼며, 맞는 모양이 아니면 금고를 닫는다", () =>
    {
        const THIRD = Buffer.alloc(32, 9);
        const ring = vaultKey(root, { KERNEL_VAULT_KEY: KEY.toString("base64"), KERNEL_VAULT_KEY_PREVIOUS: ` ${OTHER.toString("hex")}, ${THIRD.toString("base64url")} ,${KEY.toString("base64")}` });

        expect(ring).toMatchObject({ ok: true, key: KEY, previous: [OTHER, THIRD] });
        expect(vaultKey(root, { KERNEL_VAULT_KEY: KEY.toString("base64") })).toMatchObject({ ok: true, previous: [] });
        expect(vaultKey(root, { KERNEL_VAULT_KEY: KEY.toString("base64"), KERNEL_VAULT_KEY_PREVIOUS: "짧은 키" })).toEqual({ ok: false, reason: "invalid" });
    });

    it("키는 base64 · base64url · 16진수로 적은 32바이트만 받는다", () =>
    {
        expect(decodeVaultKey(KEY.toString("base64"))).toEqual(KEY);
        expect(decodeVaultKey(KEY.toString("base64url"))).toEqual(KEY);
        expect(decodeVaultKey(KEY.toString("hex"))).toEqual(KEY);
        expect(decodeVaultKey("짧은 키")).toBeUndefined();
        expect(vaultKey(root, { KERNEL_VAULT_KEY: "AAAA" })).toEqual({ ok: false, reason: "invalid" });
        expect(vaultKey(root, { KERNEL_VAULT_KEY: KEY.toString("base64") })).toMatchObject({ ok: true, key: KEY });
    });

    it("키가 없으면 프로덕션에서는 금고를 닫고, 개발에서는 .sessions/vault.key 를 0600 으로 만들어 다시 쓴다", () =>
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
