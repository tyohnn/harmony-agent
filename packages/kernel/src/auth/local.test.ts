import { describe, expect, it } from "vitest";

import { memoryStore } from "@os-playground/agents";

import { jarOf, LOCAL_SESSION_COOKIE } from "./cookies";
import { authSecret, localAuth, readSession, sessionValue } from "./local";
import { hashPassword, verifyPassword } from "./password";

const SECRET = Buffer.from("local-auth-test-secret-0123456789abcdef", "utf8");
const NOW = new Date("2026-11-05T09:00:00.000Z");
const USER = "00000000-0000-4000-8000-000000000101";

describe("비밀번호 해시", () =>
{
    it("scrypt$N$r$p$소금$해시 모양으로 짓고, 같은 비밀번호만 맞는다", async () =>
    {
        const hash = await hashPassword("playground");

        expect(hash).toMatch(/^scrypt\$16384\$8\$1\$[\w-]+\$[\w-]+$/);
        expect(await verifyPassword("playground", hash)).toBe(true);
        expect(await verifyPassword("Playground", hash)).toBe(false);
    });

    it("소금이 달라 같은 비밀번호도 해시가 다르다", async () =>
    {
        expect(await hashPassword("playground")).not.toBe(await hashPassword("playground"));
    });

    it("모양이 틀린 해시는 던지지 않고 맞지 않음으로 답한다", async () =>
    {
        expect(await verifyPassword("playground", "bcrypt$x")).toBe(false);
        expect(await verifyPassword("playground", "scrypt$abc$8$1$c2FsdA$aGFzaA")).toBe(false);
        expect(await verifyPassword("playground", "")).toBe(false);
    });
});

describe("로컬 어댑터의 세션 쿠키", () =>
{
    it("서명한 쿠키는 그 사람으로 읽히고 7일 뒤에 끝난다", () =>
    {
        const value = sessionValue(SECRET, USER, NOW);

        expect(readSession(SECRET, value, NOW)).toEqual({ userId: USER });
        expect(readSession(SECRET, value, new Date(NOW.getTime() + 7 * 24 * 60 * 60 * 1000 + 1))).toBeUndefined();
    });

    it("다른 비밀로 서명했거나 본문을 고친 쿠키는 읽지 않는다", () =>
    {
        const value = sessionValue(SECRET, USER, NOW);
        const [, signature] = value.split(".");
        const forged = `${Buffer.from(JSON.stringify({ u: "00000000-0000-4000-8000-000000000102", e: NOW.getTime() + 1000 })).toString("base64url")}.${signature ?? ""}`;

        expect(readSession(Buffer.from("another-secret-another-secret-0000", "utf8"), value, NOW)).toBeUndefined();
        expect(readSession(SECRET, forged, NOW)).toBeUndefined();
        expect(readSession(SECRET, "not-a-cookie", NOW)).toBeUndefined();
    });
});

describe("로컬 어댑터", () =>
{
    const make = async () =>
    {
        const store = memoryStore();

        await store.ensureLocalAccount({ userId: USER, email: "me@playground.local", name: "나", passwordHash: await hashPassword("playground"), createdAt: NOW.toISOString() });

        return localAuth(store, SECRET, { secure: false });
    };

    it("이메일(대소문자 · 빈칸을 가리지 않는다)과 비밀번호가 맞으면 httpOnly 세션 쿠키를 주고, 그 쿠키로 사람을 확인한다", async () =>
    {
        const auth = await make();
        const signed = await auth.signIn("  Me@Playground.local ", "playground", NOW);

        expect(signed).toMatchObject({ ok: true, identity: { userId: USER, email: "me@playground.local" }, cookie: { name: LOCAL_SESSION_COOKIE, httpOnly: true, secure: false, maxAge: 604800 } });
        expect(signed.ok ? await auth.identify(jarOf(`${LOCAL_SESSION_COOKIE}=${encodeURIComponent(signed.cookie.value)}`), NOW) : undefined).toEqual({ userId: USER });
    });

    it("비밀번호가 틀리거나 없는 이메일이면 같은 모양으로 거절한다", async () =>
    {
        const auth = await make();

        expect(await auth.signIn("me@playground.local", "wrong", NOW)).toEqual({ ok: false });
        expect(await auth.signIn("nobody@playground.local", "playground", NOW)).toEqual({ ok: false });
    });

    it("세션 쿠키가 없으면 아무도 아니고, 나가기는 세션 쿠키를 삭제한다", async () =>
    {
        const auth = await make();

        expect(await auth.identify(jarOf(null), NOW)).toBeUndefined();
        expect(auth.signOut()).toEqual([{ name: LOCAL_SESSION_COOKIE, value: "", maxAge: 0, httpOnly: true, secure: false }]);
    });
});

describe("쿠키를 서명하는 비밀", () =>
{
    it("AUTH_SECRET 을 먼저 쓰고, 32바이트보다 짧으면 받지 않는다", () =>
    {
        expect(authSecret("/nowhere", { AUTH_SECRET: "x".repeat(32) })).toEqual({ ok: true, secret: Buffer.from("x".repeat(32)) });
        expect(authSecret("/nowhere", { AUTH_SECRET: "short" })).toEqual({ ok: false, reason: "short" });
    });

    it("프로덕션 빌드에서 AUTH_SECRET 이 없으면 비밀을 만들지 않는다", () =>
    {
        expect(authSecret("/nowhere", { NODE_ENV: "production" })).toEqual({ ok: false, reason: "missing" });
    });
});
