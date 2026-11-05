import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * 앱 자격 증명 금고의 봉인(7b-2). 토큰 · 클라이언트 비밀 · 진행 중인 인가 흐름을 AES-256-GCM 으로 봉인해 장부에 둔다.
 *
 * | 변수 | 뜻 |
 * |---|---|
 * | `KERNEL_VAULT_KEY` | 32바이트 열쇠. base64 · base64url · 16진수 가운데 하나로 적는다. `openssl rand -base64 32` 로 만든다 |
 *
 * ⚠ **봉인한 글은 `v1.<열쇠 표지>.<iv>.<암호문과 태그>` 다.** 열쇠 표지는 열쇠의 SHA-256 앞 8자리라서, 열쇠가 바뀌면 풀기 전에 알아챈다.
 * ⚠ **봉인은 문맥(테넌트 · 앱 · 쓰임)에 묶인다(AAD).** 장부를 고칠 수 있는 사람이 다른 앱의 줄로 글을 옮겨 적어도 풀리지 않는다.
 * ⚠ **열쇠가 없으면 개발에서만 `.sessions/vault.key` 를 만들어 쓴다.** 그 파일은 장부 옆에 있어 봉인이 지키는 것이 없다. 프로덕션
 *    (`NODE_ENV=production`)에서는 만들지 않고 금고를 닫는다. 배포한 창은 `KERNEL_VAULT_KEY` 를 꼭 넣는다.
 * ⚠ 열쇠를 바꾸면 지난 글은 풀리지 않아 모든 앱을 다시 연결해야 한다. 열쇠 둘을 함께 받아 옮겨 봉인하는 일은 아직 없다.
 */
const ALGORITHM = "aes-256-gcm";
const VERSION = "v1";

export type VaultKey = { readonly ok: true; readonly key: Buffer; readonly id: string } | { readonly ok: false; readonly reason: "missing" | "invalid" };

const keyId = (key: Buffer): string => createHash("sha256").update(key).digest("hex").slice(0, 8);

/** 적힌 열쇠를 32바이트로 읽는다. 16진수 64자리, 아니면 base64 · base64url 로 본다 */
export const decodeVaultKey = (text: string): Buffer | undefined =>
{
    const trimmed = text.trim();
    const bytes = /^[0-9a-fA-F]{64}$/.test(trimmed) ? Buffer.from(trimmed, "hex") : Buffer.from(trimmed.replace(/-/g, "+").replace(/_/g, "/"), "base64");

    return bytes.length === 32 ? bytes : undefined;
};

const devKeyFile = (root: string): string => join(root, ".sessions", "vault.key");

const devKey = (root: string): Buffer =>
{
    const file = devKeyFile(root);

    if (existsSync(file))
    {
        const read = decodeVaultKey(readFileSync(file, "utf8"));

        if (read !== undefined)
        {
            return read;
        }
    }

    const made = randomBytes(32);

    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${made.toString("base64")}\n`, { mode: 0o600 });
    chmodSync(file, 0o600);

    return made;
};

/** 금고의 열쇠. `KERNEL_VAULT_KEY` 를 먼저 보고, 없으면 개발에서만 `.sessions/vault.key` 를 쓴다 */
export const vaultKey = (root: string, env: NodeJS.ProcessEnv = process.env): VaultKey =>
{
    const given = env.KERNEL_VAULT_KEY ?? "";

    if (given !== "")
    {
        const key = decodeVaultKey(given);

        return key === undefined ? { ok: false, reason: "invalid" } : { ok: true, key, id: keyId(key) };
    }

    if (env.NODE_ENV === "production")
    {
        return { ok: false, reason: "missing" };
    }

    const key = devKey(root);

    return { ok: true, key, id: keyId(key) };
};

/** 글을 봉인한다. 같은 글도 봉인할 때마다 iv 가 달라 다른 글이 된다 */
export const seal = (key: Buffer, plaintext: string, context: string): string =>
{
    const iv = randomBytes(12);
    const cipher = createCipheriv(ALGORITHM, key, iv);

    cipher.setAAD(Buffer.from(context, "utf8"));

    const body = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final(), cipher.getAuthTag()]);

    return [VERSION, keyId(key), iv.toString("base64url"), body.toString("base64url")].join(".");
};

/** 봉인한 글을 푼다. 열쇠나 문맥이 다르거나 글이 바뀌었으면 `undefined` 다 */
export const unseal = (key: Buffer, sealed: string, context: string): string | undefined =>
{
    const [version, id, iv, body, ...rest] = sealed.split(".");

    if (version !== VERSION || id !== keyId(key) || iv === undefined || body === undefined || rest.length > 0)
    {
        return undefined;
    }

    try
    {
        const bytes = Buffer.from(body, "base64url");
        const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(iv, "base64url"));

        decipher.setAAD(Buffer.from(context, "utf8"));
        decipher.setAuthTag(bytes.subarray(bytes.length - 16));

        return Buffer.concat([decipher.update(bytes.subarray(0, bytes.length - 16)), decipher.final()]).toString("utf8");
    }
    catch
    {
        return undefined;
    }
};
