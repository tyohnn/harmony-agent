import { createPublicKey, verify, type KeyObject, type webcrypto } from "node:crypto";

import type { Identity } from "@os-playground/agents";

import type { CookieJar, SetCookie } from "./cookies";

/**
 * Supabase 어댑터(12단계). 배포한 창이 쓴다. 브라우저의 `@supabase/ssr` 이 남긴 세션 쿠키에서 접근 토큰(JWT)을 꺼내 프로젝트의 JWKS 로
 * 확인한다. GoTrue 를 부르지 않는다.
 *
 * | 변수 | 뜻 |
 * |---|---|
 * | `SUPABASE_URL` | 프로젝트 주소(`https://<ref>.supabase.co`). 없으면 `NEXT_PUBLIC_SUPABASE_URL` 을 본다. 둘 다 없으면 아무도 들이지 않는다 |
 *
 * ⚠ **쿠키는 `sb-<ref>-auth-token` 이고, 길면 `.0` · `.1` 로 나뉜다.** 값은 `base64-` 와 세션 JSON 의 base64url 이다(`@supabase/ssr`
 *    0.12.7 의 `cookies.js` · `utils/chunker.js` 에서 확인). 접두가 없으면 JSON 그대로 읽는다.
 * ⚠ **비대칭 열쇠(ES256 · RS256)만 받는다.** JWKS 는 비대칭 열쇠만 내준다. HS256(공유 비밀)과 `none` 은 거절한다.
 * ⚠ 확인하는 칸: 서명 · `iss`(`<주소>/auth/v1`) · `aud` 에 `authenticated` · `exp` · `role` 이 `authenticated` · `sub` 가 uuid 꼴.
 *    `user_metadata` 는 사람이 고칠 수 있어 판정에 쓰지 않는다. 조직과 역할은 장부의 `member` 가 정한다.
 * ⚠ JWKS 는 10분 담아 둔다. 모르는 `kid` 가 오면 1분에 한 번까지 다시 읽는다(Supabase 의 가장자리도 10분 담는다).
 * ⚠ 토큰을 새로 고치는 일은 하지 않는다. 끝난 토큰이면 들이지 않고, 브라우저의 Supabase 클라이언트가 새로 고친 쿠키를 다시 보낸다.
 */
const JWKS_TTL_MS = 10 * 60 * 1000;
const REFETCH_MS = 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BASE64_PREFIX = "base64-";

export interface SupabaseAuth
{
    readonly kind: "supabase";
    readonly identify: (jar: CookieJar, now: Date) => Promise<Identity | undefined>;
    readonly signOut: (jar: CookieJar) => ReadonlyArray<SetCookie>;
}

export type FetchJson = (url: string) => Promise<unknown>;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** 프로젝트 주소의 첫 이름이 쿠키의 열쇠다(supabase-js 의 기본 `storageKey`) */
export const storageKey = (projectUrl: string): string => `sb-${new URL(projectUrl).hostname.split(".")[0] ?? ""}-auth-token`;

/** 나뉜 쿠키를 이어 붙인다. 나뉘지 않았으면 그 하나다 */
const combined = (jar: CookieJar, key: string): string | undefined =>
{
    const whole = jar.get(key);

    if (whole !== undefined && whole !== "")
    {
        return whole;
    }

    const chunks: Array<string> = [];

    for (let index = 0; ; index += 1)
    {
        const chunk = jar.get(`${key}.${index}`);

        if (chunk === undefined || chunk === "")
        {
            break;
        }

        chunks.push(chunk);
    }

    return chunks.length === 0 ? undefined : chunks.join("");
};

/** 세션 쿠키에서 접근 토큰을 꺼낸다 */
export const accessTokenOf = (jar: CookieJar, key: string): string | undefined =>
{
    const raw = combined(jar, key);

    if (raw === undefined)
    {
        return undefined;
    }

    try
    {
        const text = raw.startsWith(BASE64_PREFIX) ? Buffer.from(raw.slice(BASE64_PREFIX.length), "base64url").toString("utf8") : raw;
        const session: unknown = JSON.parse(text);

        return isRecord(session) && typeof session.access_token === "string" ? session.access_token : undefined;
    }
    catch
    {
        return undefined;
    }
};

const decodePart = (part: string): unknown => JSON.parse(Buffer.from(part, "base64url").toString("utf8"));

const audiences = (aud: unknown): ReadonlyArray<unknown> => (Array.isArray(aud) ? aud : [aud]);

const stringOf = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);

/** JWKS 의 열쇠 하나에서 공개 열쇠의 칸만 옮긴다. 모양이 틀리면 createPublicKey 가 던진다 */
const publicJwk = (key: Record<string, unknown>): webcrypto.JsonWebKey => ({ kty: stringOf(key.kty), crv: stringOf(key.crv), x: stringOf(key.x), y: stringOf(key.y), n: stringOf(key.n), e: stringOf(key.e) });

interface Keys
{
    readonly keys: ReadonlyArray<Record<string, unknown>>;
    readonly at: number;
}

/**
 * JWT 하나를 확인한다. 맞으면 사람이고, 무엇이든 어긋나면 `undefined` 다.
 *
 * ⚠ 열쇠는 `kid` 로 고르고, 열쇠에 `alg` 가 적혀 있으면 머리의 `alg` 와 같아야 한다.
 */
export const verifyAccessToken = (token: string, keys: ReadonlyArray<Record<string, unknown>>, issuer: string, now: Date): Identity | undefined =>
{
    const [head, body, signature, ...rest] = token.split(".");

    if (head === undefined || body === undefined || signature === undefined || rest.length > 0)
    {
        return undefined;
    }

    try
    {
        const header = decodePart(head);
        const claims = decodePart(body);

        if (!isRecord(header) || !isRecord(claims) || (header.alg !== "ES256" && header.alg !== "RS256"))
        {
            return undefined;
        }

        const jwk = keys.find((key) => key.kid === header.kid && (key.alg === undefined || key.alg === header.alg));

        if (jwk === undefined)
        {
            return undefined;
        }

        // ⚠ 모양이 틀린 열쇠면 createPublicKey 가 던지고 아래 catch 가 들이지 않는다
        const key: KeyObject = createPublicKey({ key: publicJwk(jwk), format: "jwk" });
        const signed = Buffer.from(`${head}.${body}`, "utf8");
        const valid = header.alg === "ES256"
            ? verify("sha256", signed, { key, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"))
            : verify("sha256", signed, key, Buffer.from(signature, "base64url"));
        const seconds = now.getTime() / 1000;

        if (!valid || claims.iss !== issuer || !audiences(claims.aud).includes("authenticated") || claims.role !== "authenticated"
            || typeof claims.exp !== "number" || claims.exp <= seconds || (typeof claims.nbf === "number" && claims.nbf > seconds)
            || typeof claims.sub !== "string" || !UUID.test(claims.sub))
        {
            return undefined;
        }

        return { userId: claims.sub, ...(typeof claims.email === "string" && claims.email !== "" ? { email: claims.email } : {}) };
    }
    catch
    {
        return undefined;
    }
};

const defaultFetch: FetchJson = async (url) =>
{
    const response = await fetch(url, { headers: { accept: "application/json" } });

    if (!response.ok)
    {
        throw new Error(`JWKS 를 읽지 못했어요(${response.status})`);
    }

    return response.json();
};

export const supabaseAuth = (projectUrl: string, options: { readonly fetchJson?: FetchJson; readonly secure: boolean }): SupabaseAuth =>
{
    const base = projectUrl.replace(/\/$/, "");
    const issuer = `${base}/auth/v1`;
    const key = storageKey(base);
    const fetchJson = options.fetchJson ?? defaultFetch;
    let cached: Keys | undefined;
    let lastFetch = Number.NEGATIVE_INFINITY;

    const load = async (now: number): Promise<ReadonlyArray<Record<string, unknown>>> =>
    {
        lastFetch = now;

        const body = await fetchJson(`${issuer}/.well-known/jwks.json`);
        const keys = isRecord(body) && Array.isArray(body.keys) ? body.keys.filter(isRecord) : [];

        cached = { keys, at: now };

        return keys;
    };

    const keysFor = async (kid: unknown, now: number): Promise<ReadonlyArray<Record<string, unknown>>> =>
    {
        if (cached === undefined || now - cached.at > JWKS_TTL_MS)
        {
            return load(now);
        }

        // ⚠ 모르는 kid 는 열쇠를 돌렸다는 뜻일 수 있다. 다만 아무 kid 로나 두드려 JWKS 를 매번 읽게 하지 못하게 1분에 한 번까지만 읽는다
        if (!cached.keys.some((found) => found.kid === kid) && now - lastFetch > REFETCH_MS)
        {
            return load(now);
        }

        return cached.keys;
    };

    return {
        kind: "supabase",
        identify: async (jar, now) =>
        {
            const token = accessTokenOf(jar, key);

            if (token === undefined)
            {
                return undefined;
            }

            try
            {
                const [head] = token.split(".");
                const header = head === undefined ? undefined : decodePart(head);
                const keys = await keysFor(isRecord(header) ? header.kid : undefined, now.getTime());

                return verifyAccessToken(token, keys, issuer, now);
            }
            catch (error)
            {
                console.error("[kernel] Supabase 의 세션을 확인하지 못했어요", error);

                return undefined;
            }
        },
        signOut: (jar) =>
            jar.names()
                .filter((name) => name === key || name.startsWith(`${key}.`))
                .map((name) => ({ name, value: "", maxAge: 0, httpOnly: false, secure: options.secure })),
    };
};
