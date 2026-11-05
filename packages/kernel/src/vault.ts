import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * 앱 자격 증명 금고의 봉인(7b-2). 토큰 · 클라이언트 비밀 · 진행 중인 인가 흐름을 AES-256-GCM 으로 봉인해 장부에 둔다.
 *
 * | 변수 | 뜻 |
 * |---|---|
 * | `KERNEL_VAULT_KEY` | 32바이트 열쇠. base64 · base64url · 16진수 가운데 하나로 적는다. `openssl rand -base64 32` 로 만든다 |
 * | `KERNEL_VAULT_KEY_PREVIOUS` | 앞선 열쇠들(열쇠를 돌리는 동안). 쉼표로 나눠 여럿 적는다. 지금 열쇠로 봉인하지 않은 글을 연다 |
 *
 * ⚠ **봉인한 글은 `v1.<열쇠 표지>.<iv>.<암호문과 태그>` 다.** 열쇠 표지는 열쇠의 SHA-256 앞 8자리라서, 열쇠가 바뀌면 풀기 전에 알아챈다.
 * ⚠ **봉인은 문맥(테넌트 · 앱 · 쓰임)에 묶인다(AAD).** 장부를 고칠 수 있는 사람이 다른 앱의 줄로 글을 옮겨 적어도 풀리지 않는다.
 * ⚠ **열쇠가 없으면 개발에서만 `.sessions/vault.key` 를 만들어 쓴다.** 그 파일은 장부 옆에 있어 봉인이 지키는 것이 없다. 프로덕션
 *    (`NODE_ENV=production`)에서는 만들지 않고 금고를 닫는다. 배포한 창은 `KERNEL_VAULT_KEY` 를 꼭 넣는다.
 * ⚠ **열쇠 돌리기**: 새 열쇠를 `KERNEL_VAULT_KEY` 에, 지난 열쇠를 `KERNEL_VAULT_KEY_PREVIOUS` 에 넣는다. 풀 때는 글의 열쇠 표지로 꾸러미에서
 *    열쇠를 고르고, 봉인은 늘 지금 열쇠로 한다. 그래서 다음에 쓸 때(갱신 · 다시 연결) 글이 지금 열쇠로 바뀐다. 쓰지 않는 줄은
 *    `scripts/reseal-vault.mjs` 가 모두 지금 열쇠로 다시 봉인한다(`vault-rotation.ts`). 그 뒤에 앞선 열쇠를 뺀다.
 */
const ALGORITHM = "aes-256-gcm";
const VERSION = "v1";

/** 금고의 열쇠. `key` 가 지금 열쇠(봉인)이고 `previous` 는 풀기에만 쓰는 앞선 열쇠들이다 */
export type VaultKey =
    | { readonly ok: true; readonly key: Buffer; readonly id: string; readonly previous: ReadonlyArray<Buffer> }
    | { readonly ok: false; readonly reason: "missing" | "invalid" };

/** 열쇠의 표지. 열쇠의 SHA-256 앞 8자리라 열쇠를 드러내지 않는다 */
export const keyId = (key: Buffer): string => createHash("sha256").update(key).digest("hex").slice(0, 8);

/** 봉인한 글이 어느 열쇠로 봉인됐는지(열쇠 표지). 모르는 판이면 `undefined` 다 */
export const keyIdOf = (sealed: string): string | undefined =>
{
    const [version, id] = sealed.split(".");

    return version === VERSION && id !== undefined && /^[0-9a-f]{8}$/.test(id) ? id : undefined;
};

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

/** 앞선 열쇠들. 쉼표로 나눠 읽고, 하나라도 맞는 모양이 아니면 `undefined` 다. 지금 열쇠와 같은 것과 겹친 것은 뺀다 */
const previousKeys = (text: string, current: Buffer): ReadonlyArray<Buffer> | undefined =>
{
    const decoded = text.split(",").map((part) => part.trim()).filter((part) => part !== "").map(decodeVaultKey);

    if (decoded.some((key) => key === undefined))
    {
        return undefined;
    }

    return decoded.flatMap((key) => key ?? []).filter((key, index, all) => !key.equals(current) && all.findIndex((other) => other.equals(key)) === index);
};

/** 금고의 열쇠. `KERNEL_VAULT_KEY` 를 먼저 보고, 없으면 개발에서만 `.sessions/vault.key` 를 쓴다. 앞선 열쇠는 `KERNEL_VAULT_KEY_PREVIOUS` 다 */
export const vaultKey = (root: string, env: NodeJS.ProcessEnv = process.env): VaultKey =>
{
    const given = env.KERNEL_VAULT_KEY ?? "";
    const named = given === "" ? undefined : decodeVaultKey(given);

    if (given !== "" && named === undefined)
    {
        return { ok: false, reason: "invalid" };
    }

    if (named === undefined && env.NODE_ENV === "production")
    {
        return { ok: false, reason: "missing" };
    }

    const key = named ?? devKey(root);
    const previous = previousKeys(env.KERNEL_VAULT_KEY_PREVIOUS ?? "", key);

    return previous === undefined ? { ok: false, reason: "invalid" } : { ok: true, key, id: keyId(key), previous };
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

/**
 * 봉인한 글을 푼다. 글의 열쇠 표지로 꾸러미(`keys`, 지금 열쇠와 앞선 열쇠들)에서 열쇠를 고른다. 맞는 열쇠가 없거나 문맥이 다르거나 글이
 * 바뀌었으면 `undefined` 다
 */
export const unseal = (keys: ReadonlyArray<Buffer>, sealed: string, context: string): string | undefined =>
{
    const [version, id, iv, body, ...rest] = sealed.split(".");
    const key = keys.find((candidate) => keyId(candidate) === id);

    if (version !== VERSION || key === undefined || iv === undefined || body === undefined || rest.length > 0)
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
