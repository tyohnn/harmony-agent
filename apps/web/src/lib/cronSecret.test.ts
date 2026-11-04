import { describe, expect, it } from "vitest";

import { cronSecretMatches } from "./cronSecret";

describe("cron 의 비밀", () =>
{
    it("정한 비밀을 Bearer 로 실은 요청만 받는다", () =>
    {
        expect(cronSecretMatches("Bearer s3cret", "s3cret")).toBe(true);
        expect(cronSecretMatches("Bearer wrong", "s3cret")).toBe(false);
        expect(cronSecretMatches("s3cret", "s3cret")).toBe(false);
    });

    it("비밀이 정해지지 않은 배포는 아무 요청도 받지 않는다", () =>
    {
        expect(cronSecretMatches("Bearer ", "")).toBe(false);
        expect(cronSecretMatches("Bearer anything", undefined)).toBe(false);
        expect(cronSecretMatches(null, undefined)).toBe(false);
    });

    it("길이가 다른 값도 던지지 않고 거절한다", () =>
    {
        expect(cronSecretMatches("Bearer a", "a-much-longer-secret")).toBe(false);
    });
});
