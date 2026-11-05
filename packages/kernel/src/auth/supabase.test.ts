import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";

import { describe, expect, it } from "vitest";

import { jarOf } from "./cookies";
import { accessTokenOf, storageKey, supabaseAuth, verifyAccessToken } from "./supabase";

/**
 * Supabase 어댑터는 원격에 붙지 않고 여기서만 잰다. 열쇠 쌍을 지어 Supabase 가 서명한 것과 같은 모양의 접근 토큰과 세션 쿠키를 흉내 낸다.
 */
const PROJECT = "https://abcdefghijklmnopqrst.supabase.co";
const ISSUER = `${PROJECT}/auth/v1`;
const NOW = new Date("2026-11-05T09:00:00.000Z");
const SUB = "00000000-0000-4000-8000-0000000000aa";
const seconds = NOW.getTime() / 1000;

const ec = generateKeyPairSync("ec", { namedCurve: "P-256" });
const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
const stranger = generateKeyPairSync("ec", { namedCurve: "P-256" });

const jwkOf = (key: KeyObject, kid: string, alg: string): Record<string, unknown> => ({ ...key.export({ format: "jwk" }), kid, alg, use: "sig" });

const JWKS = { keys: [jwkOf(ec.publicKey, "ec-1", "ES256"), jwkOf(rsa.publicKey, "rsa-1", "RS256")] };

const part = (value: unknown): string => Buffer.from(JSON.stringify(value), "utf8").toString("base64url");

const claims = (extra: Record<string, unknown> = {}): Record<string, unknown> =>
    ({ iss: ISSUER, aud: "authenticated", role: "authenticated", sub: SUB, email: "me@example.com", exp: seconds + 3600, iat: seconds, session_id: "s", ...extra });

const token = (payload: Record<string, unknown>, options: { readonly alg?: string; readonly kid?: string; readonly key?: KeyObject } = {}): string =>
{
    const alg = options.alg ?? "ES256";
    const head = part({ alg, kid: options.kid ?? (alg === "RS256" ? "rsa-1" : "ec-1"), typ: "JWT" });
    const body = part(payload);
    const data = Buffer.from(`${head}.${body}`);
    const key = options.key ?? (alg === "RS256" ? rsa.privateKey : ec.privateKey);
    const signature = alg === "RS256" ? sign("sha256", data, key) : sign("sha256", data, { key, dsaEncoding: "ieee-p1363" });

    return `${head}.${body}.${signature.toString("base64url")}`;
};

const cookieOf = (accessToken: string): string => `base64-${Buffer.from(JSON.stringify({ access_token: accessToken, refresh_token: "r", token_type: "bearer", expires_at: seconds + 3600 }), "utf8").toString("base64url")}`;

describe("Supabase 의 세션 쿠키", () =>
{
    it("쿠키의 열쇠는 프로젝트 주소의 첫 이름이다", () =>
    {
        expect(storageKey(PROJECT)).toBe("sb-abcdefghijklmnopqrst-auth-token");
    });

    it("base64- 를 붙인 세션 JSON 에서 접근 토큰을 꺼내고, 나뉜 쿠키(.0 · .1)는 이어 붙여 읽으며, 접두가 없으면 JSON 그대로 읽는다", () =>
    {
        const value = cookieOf("tok");
        const key = storageKey(PROJECT);

        expect(accessTokenOf(jarOf(`${key}=${value}`), key)).toBe("tok");
        expect(accessTokenOf(jarOf(`${key}.0=${value.slice(0, 20)}; ${key}.1=${value.slice(20)}`), key)).toBe("tok");
        expect(accessTokenOf(jarOf(`${key}=${encodeURIComponent(JSON.stringify({ access_token: "plain" }))}`), key)).toBe("plain");
        expect(accessTokenOf(jarOf(`${key}=base64-!!!`), key)).toBeUndefined();
        expect(accessTokenOf(jarOf(null), key)).toBeUndefined();
    });
});

describe("Supabase 의 접근 토큰", () =>
{
    it("JWKS 의 ES256 · RS256 열쇠로 서명한 토큰이면 sub 를 사람으로, email 을 이메일로 읽는다", () =>
    {
        expect(verifyAccessToken(token(claims()), JWKS.keys, ISSUER, NOW)).toEqual({ userId: SUB, email: "me@example.com" });
        expect(verifyAccessToken(token(claims(), { alg: "RS256" }), JWKS.keys, ISSUER, NOW)).toEqual({ userId: SUB, email: "me@example.com" });
    });

    it("JWKS 에 없는 열쇠로 서명했거나, 서명을 고쳤거나, 열쇠의 alg 와 머리의 alg 가 다르면 들이지 않는다", () =>
    {
        const good = token(claims());
        const [head, body] = good.split(".");

        expect(verifyAccessToken(token(claims(), { key: stranger.privateKey }), JWKS.keys, ISSUER, NOW)).toBeUndefined();
        expect(verifyAccessToken(`${head ?? ""}.${part(claims({ sub: "00000000-0000-4000-8000-0000000000bb" }))}.${good.split(".")[2] ?? ""}`, JWKS.keys, ISSUER, NOW)).toBeUndefined();
        expect(verifyAccessToken(token(claims(), { alg: "RS256", kid: "ec-1" }), JWKS.keys, ISSUER, NOW)).toBeUndefined();
        expect(verifyAccessToken(`${head ?? ""}.${body ?? ""}`, JWKS.keys, ISSUER, NOW)).toBeUndefined();
    });

    it("HS256 와 none 은 받지 않는다", () =>
    {
        const head = part({ alg: "none", kid: "ec-1" });

        expect(verifyAccessToken(`${head}.${part(claims())}.`, JWKS.keys, ISSUER, NOW)).toBeUndefined();
        expect(verifyAccessToken(`${part({ alg: "HS256", kid: "ec-1" })}.${part(claims())}.c2ln`, JWKS.keys, ISSUER, NOW)).toBeUndefined();
    });

    it("다른 프로젝트가 낸 토큰(iss) · 로그인하지 않은 토큰(aud anon · role anon) · 끝난 토큰 · 아직 쓰지 못하는 토큰 · sub 가 uuid 가 아닌 토큰은 들이지 않는다", () =>
    {
        for (const extra of [{ iss: "https://other.supabase.co/auth/v1" }, { aud: "anon" }, { role: "anon" }, { role: "service_role" }, { exp: seconds - 1 }, { nbf: seconds + 60 }, { sub: "admin" }, { exp: "never" }])
        {
            expect(verifyAccessToken(token(claims(extra)), JWKS.keys, ISSUER, NOW)).toBeUndefined();
        }

        expect(verifyAccessToken(token(claims({ aud: ["authenticated", "other"] })), JWKS.keys, ISSUER, NOW)).toMatchObject({ userId: SUB });
    });
});

describe("Supabase 어댑터", () =>
{
    const key = storageKey(PROJECT);

    it("세션 쿠키의 토큰을 JWKS 로 확인하고, JWKS 는 10분 담아 둔다", async () =>
    {
        const fetched: Array<string> = [];
        const auth = supabaseAuth(PROJECT, { secure: true, fetchJson: async (url) => { fetched.push(url); return JWKS; } });
        const jar = jarOf(`${key}=${cookieOf(token(claims()))}`);

        expect(await auth.identify(jar, NOW)).toEqual({ userId: SUB, email: "me@example.com" });
        expect(await auth.identify(jar, new Date(NOW.getTime() + 5 * 60 * 1000))).toMatchObject({ userId: SUB });
        expect(fetched).toEqual([`${ISSUER}/.well-known/jwks.json`]);
    });

    it("모르는 kid 가 오면 JWKS 를 다시 읽되 1분에 한 번까지만 읽는다", async () =>
    {
        let served: { readonly keys: ReadonlyArray<Record<string, unknown>> } = { keys: [jwkOf(ec.publicKey, "ec-1", "ES256")] };
        let fetches = 0;
        const auth = supabaseAuth(PROJECT, { secure: true, fetchJson: async () => { fetches += 1; return served; } });
        const rotated = jarOf(`${key}=${cookieOf(token(claims(), { alg: "RS256" }))}`);

        expect(await auth.identify(jarOf(`${key}=${cookieOf(token(claims()))}`), NOW)).toMatchObject({ userId: SUB });

        served = JWKS;

        expect(await auth.identify(rotated, new Date(NOW.getTime() + 30 * 1000))).toBeUndefined();
        expect(await auth.identify(rotated, new Date(NOW.getTime() + 61 * 1000))).toMatchObject({ userId: SUB });
        expect(fetches).toBe(2);
    });

    it("JWKS 를 읽지 못하면 들이지 않고, 나가기는 나뉜 세션 쿠키를 모두 지운다", async () =>
    {
        const auth = supabaseAuth(PROJECT, { secure: true, fetchJson: async () => { throw new Error("닿지 않음"); } });
        const errors: Array<unknown> = [];
        const original = console.error;

        console.error = (...args: ReadonlyArray<unknown>) => void errors.push(args);

        try
        {
            expect(await auth.identify(jarOf(`${key}=${cookieOf(token(claims()))}`), NOW)).toBeUndefined();
        }
        finally
        {
            console.error = original;
        }

        expect(errors).toHaveLength(1);
        expect(auth.signOut(jarOf(`${key}.0=a; ${key}.1=b; other=c`)).map((cookie) => [cookie.name, cookie.maxAge])).toEqual([[`${key}.0`, 0], [`${key}.1`, 0]]);
    });
});
