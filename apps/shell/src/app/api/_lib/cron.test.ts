import { describe, expect, it } from "vitest";

import { cronAuthorized } from "./cron";

/**
 * Vercel Cron 이 호출하는 창구의 문. 헤더는 `Authorization: Bearer <CRON_SECRET>` 이다.
 */
const SECRET = "c3a1f0e2b4d6a8c0e2f4a6b8d0c2e4f6";

describe("시계 창구의 문", () =>
{
    it("서버의 비밀과 같은 Bearer 헤더만 들인다", () =>
    {
        expect(cronAuthorized(`Bearer ${SECRET}`, SECRET)).toBe(true);
    });

    it("헤더가 없거나 · 비밀이 틀렸거나 · Bearer 가 빠졌거나 · 앞뒤에 다른 문자가 붙으면 거절한다", () =>
    {
        expect([null, "", `Bearer ${SECRET}x`, SECRET, `bearer ${SECRET}`, ` Bearer ${SECRET}`, "Bearer "].map((header) => cronAuthorized(header, SECRET))).toEqual([false, false, false, false, false, false, false]);
    });

    it("서버에 비밀이 없거나 비었으면 어떤 헤더든 항상 거절한다", () =>
    {
        expect(["Bearer ", "Bearer undefined", "Bearer  ", null].flatMap((header) => [cronAuthorized(header, undefined), cronAuthorized(header, ""), cronAuthorized(header, " ")])).toEqual(Array.from({ length: 12 }, () => false));
    });
});
