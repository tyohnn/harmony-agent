import { describe, expect, it } from "vitest";

import { linkState } from "./browserLinksApi";

describe("브라우저 연결의 상태", () =>
{
    const now = Date.parse("2026-11-09T09:00:00.000Z");
    const at = (ms: number): string => new Date(now - ms).toISOString();

    it("확장이 90초째까지 물었으면 연결됨, 넘으면 꺼짐, 한 번도 묻지 않았으면 연결 전, 거뒀으면 연결 끊김이다", () =>
    {
        expect(linkState({ lastSeenAt: at(90_000) }, now)).toBe("live");
        expect(linkState({ lastSeenAt: at(90_001) }, now)).toBe("idle");
        expect(linkState({}, now)).toBe("never");
        expect(linkState({ lastSeenAt: at(1), revokedAt: at(0) }, now)).toBe("revoked");
    });
});
