import { describe, expect, it } from "vitest";

import { createHmac } from "node:crypto";

import { deriveSecret, openClaims, sealClaims, signatureMatches, signature } from "./signing";

const secret = Buffer.alloc(32, 7);
const other = Buffer.alloc(32, 8);

describe("서명", () =>
{
    it("봉인한 값은 같은 비밀로 그대로 열린다", () =>
    {
        expect(openClaims(secret, sealClaims(secret, { u: "user_1", e: 5 }))).toEqual({ u: "user_1", e: 5 });
    });

    it("다른 비밀로 봉인한 토큰은 열리지 않는다", () =>
    {
        expect(openClaims(secret, sealClaims(other, { u: "user_1" }))).toBeUndefined();
    });

    it("본문을 바꾼 토큰은 열리지 않는다", () =>
    {
        const [, given] = sealClaims(secret, { u: "user_1" }).split(".");
        const forged = `${Buffer.from(JSON.stringify({ u: "user_2" }), "utf8").toString("base64url")}.${given ?? ""}`;

        expect(openClaims(secret, forged)).toBeUndefined();
    });

    it("점이 하나가 아닌 토큰과 객체가 아닌 본문은 열리지 않는다", () =>
    {
        const body = Buffer.from("[1]", "utf8").toString("base64url");

        expect(openClaims(secret, "a.b.c")).toBeUndefined();
        expect(openClaims(secret, `${body}.${signature(secret, body)}`)).toBeUndefined();
    });

    it("길이가 다른 서명은 비교하지 않고 거절한다", () =>
    {
        expect(signatureMatches(secret, "body", "short")).toBe(false);
        expect(signatureMatches(secret, "body", signature(secret, "body"))).toBe(true);
    });

    it("앱의 키는 KERNEL_APP_SECRET 을 그대로 쓰고, 다른 사용량은 사용량 이름으로 HMAC 을 걸어 나눈다", () =>
    {
        expect(deriveSecret("raw", "s3cret")).toEqual(Buffer.from("s3cret", "utf8"));
        expect(deriveSecret("os-playground/file-url", "s3cret")).toEqual(createHmac("sha256", "s3cret").update("os-playground/file-url").digest());
        expect(deriveSecret("os-playground/widget-sandbox", "s3cret")).not.toEqual(deriveSecret("os-playground/file-url", "s3cret"));
        expect(deriveSecret("raw", "")).toBeUndefined();
    });
});
