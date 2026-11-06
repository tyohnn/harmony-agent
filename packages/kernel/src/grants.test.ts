import { describe, expect, it } from "vitest";

import { grantTenant, grantToken, signedToken, verifyGrant } from "./grants";

/** 같은 비밀로 서명한 두 종류의 열쇠(앱 · 시스템 도구)가 서로의 창구에서 듣지 않는지 잰다 */
describe("열쇠의 종류", () =>
{
    const now = new Date();
    const os = signedToken({ k: "os", s: "s1", t: "t1", u: "차례", e: now.getTime() + 60_000 });

    it("시스템 도구의 열쇠는 앱의 창구가 받지 않고 조직도 정하지 못한다", () =>
    {
        expect(verifyGrant(os, "app", "s1", "t1", now)).toBe(false);
        expect(grantTenant(os, now)).toBeUndefined();
    });

    it("앱의 열쇠는 그 앱 · 그 세션 · 그 조직에서 듣는다", () =>
    {
        const token = grantToken("app", "s1", "t1", now);

        expect(verifyGrant(token, "app", "s1", "t1", now)).toBe(true);
        expect(grantTenant(token, now)).toBe("t1");
    });
});
