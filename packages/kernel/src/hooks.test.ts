import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import { newHookSecret, signHook, verifyHook } from "./hooks";

/**
 * 들어오는 웹훅의 서명. Managed Agents 의 웹훅과 같은 Standard Webhooks 모양이다:
 * `webhook-id` · `webhook-timestamp` · `webhook-signature: v1,<base64(HMAC-SHA256(비밀, "id.timestamp.본문"))>`.
 */
const NOW = new Date("2026-11-05T00:00:00.000Z");
const STAMP = String(NOW.getTime() / 1000);
const BODY = JSON.stringify({ ref: "main" });

const signed = (secret: string, body = BODY, id = "msg_1", timestamp = STAMP) => ({ id, timestamp, signature: signHook(secret, id, timestamp, body) });

describe("들어오는 웹훅의 서명", () =>
{
    it("비밀은 whsec_ 와 32바이트의 base64 이고 만들 때마다 다르다", () =>
    {
        const secret = newHookSecret();

        expect(secret).toMatch(/^whsec_[A-Za-z0-9+/]{43}=$/);
        expect(Buffer.from(secret.slice("whsec_".length), "base64")).toHaveLength(32);
        expect(newHookSecret()).not.toBe(secret);
    });

    it("서명은 비밀의 바이트로 「번호.시각.본문」을 HMAC-SHA256 한 base64 이고, 맞는 서명이면 받는다", () =>
    {
        const secret = newHookSecret();
        const expected = createHmac("sha256", Buffer.from(secret.slice("whsec_".length), "base64")).update(`msg_1.${STAMP}.${BODY}`).digest("base64");

        expect(signHook(secret, "msg_1", STAMP, BODY)).toBe(`v1,${expected}`);
        expect(verifyHook(secret, signed(secret), BODY, NOW)).toBe("ok");
    });

    it("본문이나 번호가 바뀌었거나 다른 비밀로 서명했으면 받지 않는다", () =>
    {
        const secret = newHookSecret();

        expect(verifyHook(secret, signed(secret), JSON.stringify({ ref: "dev" }), NOW)).toBe("invalid");
        expect(verifyHook(secret, { ...signed(secret), id: "msg_2" }, BODY, NOW)).toBe("invalid");
        expect(verifyHook(secret, signed(newHookSecret()), BODY, NOW)).toBe("invalid");
    });

    it("5분보다 오래되었거나 5분보다 앞선 시각의 서명은 받지 않는다", () =>
    {
        const secret = newHookSecret();
        const at = (seconds: number): string => String(NOW.getTime() / 1000 + seconds);

        expect(verifyHook(secret, signed(secret, BODY, "msg_1", at(-299)), BODY, NOW)).toBe("ok");
        expect(verifyHook(secret, signed(secret, BODY, "msg_1", at(-301)), BODY, NOW)).toBe("stale");
        expect(verifyHook(secret, signed(secret, BODY, "msg_1", at(301)), BODY, NOW)).toBe("stale");
    });

    it("서명 머리에 여럿이 있으면 하나만 맞아도 받고, 머리가 빠졌거나 모양이 틀리면 받지 않는다", () =>
    {
        const secret = newHookSecret();
        const good = signed(secret);

        expect(verifyHook(secret, { ...good, signature: `v1,${"A".repeat(44)} ${good.signature}` }, BODY, NOW)).toBe("ok");
        expect(verifyHook(secret, { ...good, signature: null }, BODY, NOW)).toBe("missing");
        expect(verifyHook(secret, { ...good, id: "" }, BODY, NOW)).toBe("missing");
        expect(verifyHook(secret, { ...good, timestamp: "어제" }, BODY, NOW)).toBe("missing");
        expect(verifyHook(secret, { ...good, signature: good.signature.replace("v1,", "v2,") }, BODY, NOW)).toBe("invalid");
        expect(verifyHook(secret, { ...good, signature: "v1,짧다" }, BODY, NOW)).toBe("invalid");
    });
});
