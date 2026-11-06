import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * 채널의 신원 증서에 서명하는 열쇠(ES256, P-256)와 그 공개 열쇠의 JWKS(`docs/decisions/2026-11-05-앱의-자격-증명은-청중을-따르고-에이전트는-로그인-대신-신원을-제시한다.md`).
 * 앱의 인가 서버는 우리 창을 발급자로 등록하고 `<창>/oauth/jwks.json` 의 열쇠로 증서를 확인한다.
 *
 * | 변수 | 쓰임 |
 * |---|---|
 * | `KERNEL_ASSERTION_KEY` | 지금 열쇠. P-256 개인 열쇠의 PEM(PKCS8)이나 그 PEM 을 base64 로 적은 것. 서명은 늘 이 열쇠로 한다 |
 * | `KERNEL_ASSERTION_KEY_PREVIOUS` | 앞선 열쇠들(쉼표로 여럿, 같은 모양). 서명하지 않고 JWKS 에만 싣는다. 이미 내준 증서는 5분 안에 끝나므로 돌린 뒤 잠깐만 둔다 |
 *
 * ⚠ **열쇠가 없으면 개발에서만 `.sessions/assertion.key` 를 만들어 쓴다**(0600). 금고의 열쇠와 같은 규칙이다. 프로덕션에서 열쇠가 없으면 증서를 짓지
 *    않고, 채널의 차례는 그 앱을 쓰지 못한다(사람이 맺은 채널의 연결도 없으면 연결하지 않은 앱과 같다).
 * ⚠ 열쇠 번호(`kid`)는 공개 열쇠의 JWK 지문(RFC 7638)이다. 같은 열쇠는 늘 같은 번호다.
 */
export interface AssertionKeys
{
    readonly kid: string;
    readonly key: KeyObject;
    readonly jwks: { readonly keys: ReadonlyArray<Readonly<Record<string, string>>> };
}

export type AssertionKeysResult = ({ readonly ok: true } & AssertionKeys) | { readonly ok: false; readonly reason: "missing" | "invalid" };

const readKey = (text: string): KeyObject | undefined =>
{
    const trimmed = text.trim();
    const pem = trimmed.startsWith("-----BEGIN") ? trimmed : Buffer.from(trimmed, "base64").toString("utf8");

    try
    {
        const key = createPrivateKey(pem);

        return key.asymmetricKeyType === "ec" && key.asymmetricKeyDetails?.namedCurve === "prime256v1" ? key : undefined;
    }
    catch
    {
        return undefined;
    }
};

const devKeyFile = (root: string): string => join(root, ".sessions", "assertion.key");

const devKey = (root: string): KeyObject =>
{
    const file = devKeyFile(root);
    const found = existsSync(file) ? readKey(readFileSync(file, "utf8")) : undefined;

    if (found !== undefined)
    {
        return found;
    }

    const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });

    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
    chmodSync(file, 0o600);

    return privateKey;
};

/** 공개 열쇠의 JWK 와 그 지문(RFC 7638: crv · kty · x · y 를 사전 차례로) */
const publicJwk = (key: KeyObject): Readonly<Record<string, string>> =>
{
    const jwk = createPublicKey(key).export({ format: "jwk" });
    const base = { crv: String(jwk.crv), kty: String(jwk.kty), x: String(jwk.x), y: String(jwk.y) };
    const kid = createHash("sha256").update(JSON.stringify(base)).digest("base64url");

    return { ...base, kid, alg: "ES256", use: "sig" };
};

export const assertionKeys = (root: string, env: NodeJS.ProcessEnv = process.env): AssertionKeysResult =>
{
    const given = env.KERNEL_ASSERTION_KEY ?? "";
    const named = given === "" ? undefined : readKey(given);

    if (given !== "" && named === undefined)
    {
        return { ok: false, reason: "invalid" };
    }

    if (named === undefined && env.NODE_ENV === "production")
    {
        return { ok: false, reason: "missing" };
    }

    const key = named ?? devKey(root);
    const previous = (env.KERNEL_ASSERTION_KEY_PREVIOUS ?? "").split(",").map((part) => part.trim()).filter((part) => part !== "").map(readKey);

    if (previous.some((found) => found === undefined))
    {
        return { ok: false, reason: "invalid" };
    }

    const current = publicJwk(key);
    const keys = [current, ...previous.flatMap((found) => (found === undefined ? [] : [publicJwk(found)]))].filter((jwk, index, all) => all.findIndex((other) => other.kid === jwk.kid) === index);

    return { ok: true, kid: current.kid ?? "", key, jwks: { keys } };
};

/** 칸을 ES256 으로 서명한 JWT */
export const signJwt = (keys: AssertionKeys, claims: Readonly<Record<string, unknown>>): string =>
{
    const head = Buffer.from(JSON.stringify({ alg: "ES256", typ: "JWT", kid: keys.kid })).toString("base64url");
    const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
    const signature = sign("sha256", Buffer.from(`${head}.${body}`), { key: keys.key, dsaEncoding: "ieee-p1363" }).toString("base64url");

    return `${head}.${body}.${signature}`;
};

/** 창이 내놓는 공개 열쇠들. 서명 열쇠가 없으면(프로덕션에 열쇠를 넣지 않았다) 빈 목록이다 */
export const publicJwks = (root: string, env: NodeJS.ProcessEnv = process.env): { readonly keys: ReadonlyArray<Readonly<Record<string, string>>> } =>
{
    const keys = assertionKeys(root, env);

    return keys.ok ? keys.jwks : { keys: [] };
};
