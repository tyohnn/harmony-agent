import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { type Store } from "@os-playground/ledger";
import { normalizeEmail, type Identity } from "@os-playground/org";

import { LOCAL_SESSION_COOKIE, type CookieJar, type SetCookie } from "./cookies";
import { hashPassword, verifyPassword } from "./password";

/**
 * 로컬 어댑터(12단계). 도커가 없어 GoTrue 를 띄울 수 없는 로컬과 e2e 에서 쓴다. 계정은 장부(`org.local_account`)에, 세션은 서명한
 * httpOnly 쿠키에 둔다.
 *
 * | 변수 | 뜻 |
 * |---|---|
 * | `AUTH_SECRET` | 쿠키를 서명하는 비밀(32바이트 이상). 없으면 개발에서만 `.sessions/auth.key` 를 만든다 |
 *
 * ⚠ **쿠키는 `<본문>.<서명>` 이다.** 본문은 사람의 번호와 끝나는 때(7일)이고 HMAC-SHA256 으로 서명한다. 서버에 세션 표가 없어서
 *    로그아웃은 그 브라우저의 쿠키를 지울 뿐이다. 다른 브라우저의 쿠키는 끝날 때까지 듣는다.
 * ⚠ 없는 이메일에도 해시를 한 번 셈한다. 답이 걸리는 시간으로 계정이 있는지 알아내지 못하게 한다.
 * ⚠ 프로덕션 빌드에서는 `AUTH_SECRET` 이 있어야 켜진다(`next start` 로 도는 e2e). Vercel 에서는 아예 켜지지 않는다(`auth.ts`).
 */
const LIFETIME_S = 7 * 24 * 60 * 60;

export interface LocalAuth
{
    readonly kind: "local";
    readonly identify: (jar: CookieJar, now: Date) => Promise<Identity | undefined>;
    readonly signIn: (email: string, password: string, now: Date) => Promise<{ readonly ok: true; readonly identity: Identity; readonly cookie: SetCookie } | { readonly ok: false }>;
    readonly signOut: () => ReadonlyArray<SetCookie>;
    /** 방금 세운 계정(초대 링크에서 만든 계정, 12c)의 세션 쿠키 */
    readonly issue: (userId: string, now: Date) => SetCookie;
}

export type AuthSecret = { readonly ok: true; readonly secret: Buffer } | { readonly ok: false; readonly reason: "missing" | "short" };

const devSecret = (root: string): Buffer =>
{
    const file = join(root, ".sessions", "auth.key");

    if (existsSync(file))
    {
        const read = Buffer.from(readFileSync(file, "utf8").trim(), "base64");

        if (read.length >= 32)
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

/** 쿠키를 서명하는 비밀. `AUTH_SECRET` 을 먼저 보고, 없으면 개발에서만 `.sessions/auth.key` 를 쓴다 */
export const authSecret = (root: string, env: NodeJS.ProcessEnv = process.env): AuthSecret =>
{
    const given = env.AUTH_SECRET ?? "";

    if (given !== "")
    {
        const secret = Buffer.from(given, "utf8");

        return secret.length >= 32 ? { ok: true, secret } : { ok: false, reason: "short" };
    }

    return env.NODE_ENV === "production" ? { ok: false, reason: "missing" } : { ok: true, secret: devSecret(root) };
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const sign = (secret: Buffer, body: string): string => createHmac("sha256", secret).update(body).digest("base64url");

/** 사람 하나의 세션 쿠키 값 */
export const sessionValue = (secret: Buffer, userId: string, now: Date): string =>
{
    const body = Buffer.from(JSON.stringify({ u: userId, e: now.getTime() + LIFETIME_S * 1000 }), "utf8").toString("base64url");

    return `${body}.${sign(secret, body)}`;
};

/** 세션 쿠키 값을 확인한다. 서명이 틀리거나 끝났으면 `undefined` 다 */
export const readSession = (secret: Buffer, value: string, now: Date): Identity | undefined =>
{
    const [body, signature, ...rest] = value.split(".");

    if (body === undefined || signature === undefined || rest.length > 0)
    {
        return undefined;
    }

    const expected = Buffer.from(sign(secret, body));
    const given = Buffer.from(signature);

    if (expected.length !== given.length || !timingSafeEqual(expected, given))
    {
        return undefined;
    }

    try
    {
        const claims: unknown = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));

        return isRecord(claims) && typeof claims.u === "string" && typeof claims.e === "number" && claims.e > now.getTime() ? { userId: claims.u } : undefined;
    }
    catch
    {
        return undefined;
    }
};

export const localAuth = (store: Store, secret: Buffer, options: { readonly secure: boolean }): LocalAuth =>
{
    // ⚠ 없는 이메일에도 셈할 해시. 처음 쓸 때 한 번 짓는다
    let decoy: Promise<string> | undefined;

    return {
        kind: "local",
        identify: async (jar, now) =>
        {
            const value = jar.get(LOCAL_SESSION_COOKIE);

            return value === undefined ? undefined : readSession(secret, value, now);
        },
        signIn: async (email, password, now) =>
        {
            const account = await store.findLocalAccount(normalizeEmail(email));

            decoy ??= hashPassword("decoy");

            const matched = await verifyPassword(password, account?.passwordHash ?? await decoy);

            if (account === undefined || !matched)
            {
                return { ok: false };
            }

            return {
                ok: true,
                identity: { userId: account.userId, email: account.email },
                cookie: { name: LOCAL_SESSION_COOKIE, value: sessionValue(secret, account.userId, now), maxAge: LIFETIME_S, httpOnly: true, secure: options.secure },
            };
        },
        signOut: () => [{ name: LOCAL_SESSION_COOKIE, value: "", maxAge: 0, httpOnly: true, secure: options.secure }],
        issue: (userId, now) => ({ name: LOCAL_SESSION_COOKIE, value: sessionValue(secret, userId, now), maxAge: LIFETIME_S, httpOnly: true, secure: options.secure }),
    };
};
