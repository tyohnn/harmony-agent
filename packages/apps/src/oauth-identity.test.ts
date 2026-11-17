import { describe, expect, it } from "vitest";

import { idTokenSubject, withOpenId } from "./oauth-identity";

/**
 * 연결한 사람이 인가 서버에서 누구인가. 양쪽의 이메일을 맞추지 않고 ID 토큰의 `sub` 로 잇는다.
 */
const NOW = new Date("2026-11-05T10:00:00.000Z");
const ISSUER = "https://auth.lawfirm.example";

const jwt = (claims: Record<string, unknown>): string =>
    ["eyJhbGciOiJSUzI1NiJ9", Buffer.from(JSON.stringify(claims)).toString("base64url"), "c2lnbmF0dXJl"].join(".");

const claims = { iss: ISSUER, sub: "lawyer-17", aud: "client-1", exp: NOW.getTime() / 1000 + 300, email: "kim@lawfirm.example" };

describe("ID 토큰의 사용자", () =>
{
    it("발급자 · 받는 이 · 끝나는 때가 맞으면 sub 를 읽고 이메일 같은 다른 칸은 읽지 않는다", () =>
    {
        expect(idTokenSubject(jwt(claims), { issuer: ISSUER, clientId: "client-1", now: NOW })).toBe("lawyer-17");
        expect(idTokenSubject(jwt({ ...claims, aud: ["other", "client-1"] }), { issuer: ISSUER, clientId: "client-1", now: NOW })).toBe("lawyer-17");
    });

    it("다른 발급자 · 다른 받는 이 · 끝난 토큰 · 빈 sub · 모양이 틀린 텍스트는 받지 않는다", () =>
    {
        const expected = { issuer: ISSUER, clientId: "client-1", now: NOW };

        expect(idTokenSubject(jwt({ ...claims, iss: "https://evil.example" }), expected)).toBeUndefined();
        expect(idTokenSubject(jwt({ ...claims, iss: `${ISSUER}/` }), expected)).toBeUndefined();
        expect(idTokenSubject(jwt({ ...claims, aud: "client-2" }), expected)).toBeUndefined();
        expect(idTokenSubject(jwt({ ...claims, exp: NOW.getTime() / 1000 }), expected)).toBeUndefined();
        expect(idTokenSubject(jwt({ ...claims, sub: "" }), expected)).toBeUndefined();
        expect(idTokenSubject("not-a-jwt", expected)).toBeUndefined();
        expect(idTokenSubject("a.!!!.c", expected)).toBeUndefined();
    });

    it("인가 서버가 openid 를 알렸을 때만 청하는 범위에 더한다", () =>
    {
        expect(withOpenId("cards.read", ["cards.read", "openid"])).toBe("cards.read openid");
        expect(withOpenId(undefined, ["openid"])).toBe("openid");
        expect(withOpenId("cards.read", ["cards.read"])).toBe("cards.read");
        expect(withOpenId("cards.read", undefined)).toBe("cards.read");
    });
});
